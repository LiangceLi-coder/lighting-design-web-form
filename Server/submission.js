const { createReadStream } = require("node:fs");
const FormData = require("form-data");
const axios = require("axios");

const yesNo = ["Yes", "No"];
const drawings = ["CAD", "Sketch", "Google Earth", "PDF", "REVIT", "None Provided"];
const sports = ["Sports Lighting - Outdoors", "Sports Lighting - Indoors"];
const present = (value) => typeof value === "string" && !!value.trim();

class FormError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function check(condition, message) {
  if (!condition) throw new FormError(message);
}

function date(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function number(value) {
  return (present(value) || typeof value === "number") && Number.isFinite(Number(value));
}

function parseSubmission(raw, files) {
  let data;
  try {
    if (typeof raw === "string") data = JSON.parse(raw);
  } catch {
    throw new FormError("Invalid form data. Please return to the form.");
  }
  check(data && typeof data === "object" && !Array.isArray(data), "Missing form data.");
  check(present(data.role) && present(data.address?.line1), "Check the request source and address in Step 1.");
  check(present(data.contractor) && yesNo.includes(data.activeTender) &&
    yesNo.includes(data.linkToOpportunity) && present(data.dropdown), "Complete the required fields in Step 2.");
  if (sports.includes(data.dropdown)) check(present(data.sportsArea), "Choose an LDR category in Step 2.");
  if (data.estimatedSupplyDate) check(date(data.estimatedSupplyDate), "Check the estimated supply date.");
  if (data.estimatedValue != null && data.estimatedValue !== "") {
    check(number(data.estimatedValue), "Check the estimated value.");
  }
  if (data.linkToOpportunity === "Yes") {
    check(yesNo.includes(data.opportunityExists), "Choose an existing or new opportunity.");
    if (data.opportunityExists === "Yes") {
      check(typeof data.opportunityId === "string" && /^006[a-zA-Z0-9]{12}([a-zA-Z0-9]{3})?$/.test(data.opportunityId),
        "Select an opportunity from the search results.");
    } else {
      check(present(data.businessdivision) && present(data.opportunityname) &&
        present(data.stage) && date(data.closedate), "Check the new opportunity details in Step 2.");
      check(number(data.probability) && data.probability >= 0 && data.probability <= 100,
        "Opportunity probability must be between 0 and 100.");
    }
  }
  check(yesNo.includes(data.emergency) && present(data.control),
    "Choose emergency lighting and control in Step 3.");
  check(Array.isArray(data.attachedDrawings) && data.attachedDrawings.length &&
    data.attachedDrawings.every((v) => drawings.includes(v)), "Select the drawing types or None Provided in Step 3.");
  if (data.attachedDrawings.includes("None Provided")) {
    check(!files.length && data.attachedDrawings.length === 1, "None Provided cannot be combined with drawings or files.");
  }
  check(files.every((file) => file.size > 0), "Remove empty files before submitting.");
  check(data.products == null || (Array.isArray(data.products) &&
    data.products.every((row) => typeof row?.itemNo === "string" && row.itemNo.length <= 255)),
    "Check the product list in Step 3.");
  return data;
}

function escapeSoql(value) {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\r/g, "\\r").replace(/\n/g, "\\n");
}

async function selectedProducts(conn, products = []) {
  const items = products.map((p) => p.itemNo.trim()).filter(Boolean);
  if (!items.length) return undefined;
  const codes = [...new Set(items)].map((no) => `'${escapeSoql(no)}'`).join(",");
  const result = await conn.query(`SELECT Item_No4__c, Name, Status2__c FROM Product_ATP__c WHERE Item_No4__c IN (${codes})`);
  const byCode = new Map(result.records.map((r) => [r.Item_No4__c.toUpperCase(), r]));
  return items.map((no, index) => {
    const row = byCode.get(no.toUpperCase());
    // Keep a manually entered code even if the catalog has changed.
    const label = row ? `${row.Item_No4__c} | ${row.Name || ""} | ${row.Status2__c || ""}` : `${no} | Not found in catalogue`;
    return `${index + 1}. ${label}`;
  }).join("\n");
}

function makeCase(data, summary, recordType) {
  const more = [
    data.otherInfo,
    sports.includes(data.dropdown) && `LDR category: ${data.sportsArea}`,
    `Drawing types: ${data.attachedDrawings.join(", ")}`,
  ].filter(Boolean).join("\n");
  const body = {
    RecordTypeId: recordType,
    Description: data.description || "Lighting Design request",
    Priority: data.priority || "Medium",
    Status: "Open",
    SuppliedEmail: data.email,
    SuppliedName: data.contactName,
    SuppliedPhone: data.phone,
    Case_Type__c: "Lighting Design (Web Form)",
    Address_Line_1__c: data.address.line1,
    Address_Line_2__c: data.address.line2,
    City__c: data.address.city,
    State_Province__c: data.address.state,
    Postal_Code__c: data.address.postalCode,
    Country__c: data.address.country,
    Active_Tender__c: data.activeTender,
    Contractor__c: data.contractor,
    Estimated_Supply_Date__c: data.estimatedSupplyDate,
    Sales_Territory__c: data.salesTerritory,
    Estimated_Value__c: data.estimatedValue,
    LDRCategory__c: data.dropdown,
    RequestSource__c: data.role,
    Project_Name__c: data.projectName,
    Length__c: data.size?.length,
    Width__c: data.size?.width,
    Height__c: data.size?.height,
    Ceiling__c: data.reflectance?.ceiling,
    Wall__c: data.reflectance?.wall,
    Floor__c: data.reflectance?.floor,
    WorkPlaneHeight__c: data.workplaneHeight,
    Illuminance_Level__c: data.illuminance,
    Emergency_Lighting__c: data.emergency,
    Preferred_Luminaire__c: data.luminaireType,
    Lighting_Standards__c: data.standardRequired,
    Control__c: data.control,
    Other_Information__c: more,
    Selected_Products__c: summary,
  };
  for (const [key, value] of Object.entries(body)) {
    if (value == null || value === "") delete body[key];
    else check(typeof value === "string" || typeof value === "number", "Invalid form field.");
  }
  return body;
}

async function createCase(conn, data, recordType) {
  const summary = await selectedProducts(conn, data.products || []);
  const body = makeCase(data, summary, recordType);
  if (data.linkToOpportunity === "Yes" && data.opportunityExists === "No") {
    // Create both records in a single transaction so a Case validation
    // failure never leaves an orphan Opportunity behind.
    const base = `/services/data/v${conn.version}/sobjects`;
    const { compositeResponse } = await conn.requestPost("/composite", {
      allOrNone: true,
      collateSubrequests: false,
      compositeRequest: [
        {
          method: "POST", url: `${base}/Opportunity`, referenceId: "newOpportunity",
          body: {
            Name: data.opportunityname, CloseDate: data.closedate, StageName: data.stage,
            Probability: Number(data.probability), Business_Division__c: data.businessdivision,
          },
        },
        {
          method: "POST", url: `${base}/Case`, referenceId: "designCase",
          body: { ...body, Probability__c: data.probability, Opportunity__c: "@{newOpportunity.id}" },
        },
      ],
    });
    const failed = compositeResponse?.find((r) => r.httpStatusCode >= 400 &&
      !["PROCESSING_HALTED", "ALL_OR_NONE_OPERATION_ROLLED_BACK"].includes(r.body?.[0]?.errorCode));
    if (failed) {
      const error = new Error("Salesforce rejected a record");
      error.errorCode = failed.body?.[0]?.errorCode || "COMPOSITE_ERROR";
      throw error;
    }
    const record = compositeResponse?.find((r) => r.referenceId === "designCase");
    if (compositeResponse?.length !== 2 || !compositeResponse.every((r) =>
      r.httpStatusCode === 201 && r.body?.success && r.body.id) || !record) {
      throw new Error("Unconfirmed Case creation");
    }
    return record.body.id;
  }
  if (data.linkToOpportunity === "Yes") body.Opportunity__c = data.opportunityId;
  const record = await conn.sobject("Case").create(body);
  if (!record?.success || !record.id) throw new Error("Unconfirmed Case creation");
  return record.id;
}

// Send binary multipart data, not a base64 JSON string. Even a full-sized
// drawing stays below Salesforce's multipart limit and streams from disk.
async function uploadDrawing(conn, caseId, file, post = axios.post) {
  const form = new FormData();
  form.append("entity_content", JSON.stringify({
    Title: file.originalname, PathOnClient: file.originalname, FirstPublishLocationId: caseId,
  }), { contentType: "application/json" });
  const stream = createReadStream(file.path);
  form.append("VersionData", stream, {
    filename: file.originalname.replace(/["\r\n]/g, "_"), knownLength: file.size,
    contentType: "application/octet-stream",
  });
  try {
    const result = await post(`${conn.instanceUrl}/services/data/v${conn.version}/sobjects/ContentVersion`, form, {
      headers: { ...form.getHeaders(), Authorization: `Bearer ${conn.accessToken}` },
      maxRedirects: 0, timeout: 120_000,
    });
    if (!result.data?.success || !result.data.id) throw new Error("Upload not confirmed");
  } catch (error) {
    if (error.response?.status === 401) error.errorCode = "INVALID_SESSION_ID";
    throw error;
  } finally {
    stream.destroy();
  }
}

module.exports = { FormError, parseSubmission, escapeSoql, createCase, uploadDrawing };
