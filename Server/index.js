require("dotenv").config({ quiet: true });
process.env.HTTP_TIMEOUT ||= "45000";
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const helmet = require("helmet");
const { tmpdir } = require("node:os");
const { unlink } = require("node:fs/promises");
const session = require("./sfClient");
const { FormError, parseSubmission, escapeSoql, createCase, uploadDrawing } = require("./submission");

const maxFiles = 5;
const maxSize = 50 * 1024 * 1024;
const upload = multer({
  dest: tmpdir(),
  // Busboy fires "limit" on reaching the boundary, so allow exactly 50 MiB.
  limits: { fileSize: maxSize + 1, files: maxFiles, fields: 1, fieldSize: 256 * 1024 },
  fileFilter(_req, file, cb) {
    const utf8Name = Buffer.from(file.originalname, "latin1").toString("utf8");
    if (!utf8Name.includes("\uFFFD")) file.originalname = utf8Name;
    if (!/\.(pdf|dwg|jpe?g|png|svg|zip|rar)$/i.test(file.originalname)) {
      return cb(new FormError("Unsupported drawing file type. Check Step 3."));
    }
    cb(null, true);
  },
}).array("drawingFiles", maxFiles);

function receiveFiles(req, res, next) {
  upload(req, res, (error) => {
    if (!error || error instanceof FormError) return next(error);
    if (error.code === "LIMIT_FILE_SIZE") return next(new FormError("Each file must be 50 MB or smaller.", 413));
    if (["LIMIT_FILE_COUNT", "LIMIT_UNEXPECTED_FILE"].includes(error.code)) {
      return next(new FormError("Use the drawing upload field for up to 5 files."));
    }
    next(new FormError("Could not read the upload. Please check your files."));
  });
}

function logError(stage, error) {
  const code = error.errorCode || error.code || error.name;
  // Keep bodies, access tokens, login IDs, paths and client data out of logs.
  console.error("[Lighting Design]", stage, /^[A-Z_0-9]{2,60}$/i.test(code) ? code : "ERROR");
}

function createApp({
  withConnection = session.withConnection,
  sendFile = uploadDrawing,
  recordType = process.env.SALESFORCE_CASE_RECORD_TYPE_ID || "012Oa000005Rn6bIAC",
  origins = process.env.CLIENT_ORIGIN || "http://localhost:5173,https://lightingdesignweb-form.netlify.app",
} = {}) {
  const app = express();
  app.use(helmet());
  const allowed = origins.split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  app.use(cors({ origin: allowed }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.headers.origin && !allowed.includes(req.headers.origin)) {
      return res.status(403).json({ success: false, message: "This form origin is not configured." });
    }
    next();
  });

  app.get("/api/products", async (_req, res) => {
    const products = await withConnection(async (conn) => {
      const byCode = new Map();
      let page = await conn.query("SELECT Item_No4__c, Name, Status2__c FROM Product_ATP__c WHERE Item_No4__c != null");
      while (true) {
        for (const row of page.records) {
          const itemNo = row.Item_No4__c;
          if (itemNo) byCode.set(itemNo, { itemNo, name: row.Name, status: row.Status2__c });
        }
        if (!page.nextRecordsUrl) break;
        page = await conn.queryMore(page.nextRecordsUrl);
      }
      return [...byCode.values()];
    }, { readOnly: true });
    res.json(products);
  });

  app.get("/api/opportunities", async (req, res) => {
    const term = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    if (term.length < 2) return res.json([]);
    const q = escapeSoql(term).replace(/[%_]/g, "\\$&");
    const result = await withConnection((conn) => conn.query(`
      SELECT Id, Name, StageName, CloseDate FROM Opportunity
      WHERE Name LIKE '%${q}%' ORDER BY LastModifiedDate DESC LIMIT 20
    `), { readOnly: true });
    res.json(result.records.map((o) => ({
      id: o.Id, name: o.Name, stageName: o.StageName, closeDate: o.CloseDate,
    })));
  });

  app.post("/api/lighting-design", receiveFiles, async (req, res) => {
    const files = req.files || [];
    try {
      const data = parseSubmission(req.body?.jsonData, files);
      const caseId = await withConnection((conn) => createCase(conn, data, recordType));
      const failedFiles = [];
      for (const file of files) {
        try {
          await withConnection((conn) => sendFile(conn, caseId, file));
        } catch (error) {
          logError("attachment", error);
          failedFiles.push(file.originalname);
        }
      }
      return res.json({
        success: true, caseId, failedFiles,
        message: failedFiles.length
          ? "Case created. Some uploads could not be confirmed. Check the files on this Case and attach any missing ones. Do not submit a second request."
          : files.length ? "Case created and files uploaded." : "Case created.",
      });
    } finally {
      await Promise.all(files.map((file) => unlink(file.path).catch((err) => logError("cleanup", err))));
    }
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof FormError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    logError(req.path, error);
    if (error.authFailure || ["INVALID_LOGIN", "INVALID_SESSION_ID"].includes(error.errorCode)) {
      return res.status(503).json({
        success: false, code: "SALESFORCE_AUTH",
        message: "Salesforce sign-in is unavailable. Contact the form administrator before trying again.",
      });
    }
    if (error.errorCode === "STORAGE_LIMIT_EXCEEDED") {
      return res.status(503).json({ success: false, message: "Salesforce storage is full. Contact the administrator." });
    }
    if (["INVALID_OR_NULL_FOR_RESTRICTED_PICKLIST", "REQUIRED_FIELD_MISSING", "FIELD_CUSTOM_VALIDATION_EXCEPTION",
      "STRING_TOO_LONG", "INVALID_CROSS_REFERENCE_KEY", "FIELD_INTEGRITY_EXCEPTION"].includes(error.errorCode)) {
      return res.status(422).json({
        success: false, message: "Salesforce rejected a field. Check the form and contact the administrator if this continues.",
      });
    }
    return res.status(502).json({
      success: false, message: req.method === "POST"
        ? "Could not confirm submission. Check Salesforce before retrying to avoid a duplicate Case."
        : "Salesforce is temporarily unavailable. Please try again later.",
    });
  });
  return app;
}

if (require.main === module) {
  const port = process.env.PORT || 4000;
  createApp().listen(port, () => console.log("Lighting Design listening on port", port));
}
module.exports = { createApp };
