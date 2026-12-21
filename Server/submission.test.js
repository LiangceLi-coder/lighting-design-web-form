const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { existsSync } = require("node:fs");
const express = require("express");
const multer = require("multer");
const jsforce = require("jsforce");
const { createApp } = require("./index");
const { createSession } = require("./sfClient");
const { parseSubmission, createCase } = require("./submission");

const valid = {
  role: "Builder", address: { line1: "1 Sample St", city: "Adelaide" },
  contractor: "Example", activeTender: "No", linkToOpportunity: "No",
  dropdown: "Warehouse areas", emergency: "No", control: "Non Dim",
  attachedDrawings: ["None Provided"], products: [{ itemNo: "" }],
};
const createNew = {
  ...valid, linkToOpportunity: "Yes", opportunityExists: "No",
  opportunityname: "Offline example", closedate: "2027-05-22",
  stage: "Request", probability: "0", businessdivision: "Haneco",
};
const id = "500000000000001";
const opened = "006000000000001";
const mib = 1024 * 1024;

async function listen(t, app) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function mockApp(conn, options = {}) {
  return createApp({
    withConnection: async (action) => action(conn),
    recordType: "012000000000001", origins: "http://localhost:5173",
    ...options,
  });
}

function post(url, data, files = []) {
  const body = new FormData();
  if (data !== undefined) body.set("jsonData", typeof data === "string" ? data : JSON.stringify(data));
  for (const [name, length] of files) body.append("drawingFiles", new Blob([Buffer.alloc(length)]), name);
  return fetch(url + "/api/lighting-design", { method: "POST", body });
}

function caseMock(cases) {
  return { sobject: (name) => {
    assert.equal(name, "Case");
    return { create: async (record) => { cases.push(record); return { success: true, id }; } };
  } };
}

test("Missing or malformed input never calls Salesforce", async (t) => {
  let calls = 0;
  const url = await listen(t, mockApp(null, { withConnection: () => { calls++; } }));
  for (const invalid of [undefined, "{", null, [], {}, { ...valid, address: "" }, { ...valid, linkToOpportunity: "" },
    { ...valid, control: "" }, { ...valid, contractor: "  " }, { ...valid, attachedDrawings: [] },
    { ...valid, attachedDrawings: ["PDF", "None Provided"] }, { ...valid, dropdown: "Sports Lighting - Outdoors" },
    { ...createNew, stage: "" }, { ...createNew, probability: 101 }, { ...createNew, probability: -1 },
    { ...createNew, closedate: "2026-02-29" }, { ...createNew, opportunityExists: "Yes", opportunityId: id }]) {
    const response = await post(url, invalid);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).success, false);
  }
  assert.equal(calls, 0);
});

test("Non-linked Case omits hidden opportunity fields and blank dates, keeps design details", async (t) => {
  const cases = [];
  const url = await listen(t, mockApp(caseMock(cases)));
  const response = await post(url, {
    ...valid, opportunityExists: "Yes", opportunityId: opened, probability: "80",
    size: { height: "4.5" }, reflectance: { ceiling: "70" }, estimatedSupplyDate: "",
    estimatedValue: "0", sportsArea: "Hockey", otherInfo: "Office", description: "",
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).caseId, id);
  assert.equal(cases.length, 1);
  const record = cases[0];
  assert.equal(record.RecordTypeId, "012000000000001");
  assert.equal(record.Opportunity__c, undefined);
  assert.equal(record.Probability__c, undefined);
  assert.equal(record.Estimated_Supply_Date__c, undefined);
  assert.equal(record.Estimated_Value__c, "0");
  assert.equal(record.Height__c, "4.5");
  assert.equal(record.Emergency_Lighting__c, "No");
  assert.equal(record.Ceiling__c, "70");
  assert.equal(record.City__c, "Adelaide");
  assert.equal(record.Other_Information__c, "Office\nDrawing types: None Provided");
  assert.doesNotMatch(record.Description, /test/i);
});

test("Existing Opportunity links only once and retains sports and product data", async (t) => {
  const cases = [];
  const conn = { ...caseMock(cases), query: async (q) => {
    assert.ok(q.includes("a\\'1"));
    return { records: [{ Item_No4__c: "A'1", Name: "Example", Status2__c: "Active" }] };
  } };
  const url = await listen(t, mockApp(conn));
  const res = await post(url, {
    ...valid, linkToOpportunity: "Yes", opportunityExists: "Yes", opportunityId: opened,
    dropdown: "Sports Lighting - Indoors", sportsArea: "Tennis", estimatedSupplyDate: "2028-02-29",
    products: [{ itemNo: "" }, { itemNo: " a'1 " }, { itemNo: "manual" }],
  });
  assert.equal(res.status, 200);
  assert.equal(cases.length, 1);
  assert.equal(cases[0].Opportunity__c, opened);
  assert.equal(cases[0].Estimated_Supply_Date__c, "2028-02-29");
  assert.match(cases[0].Other_Information__c, /Tennis/);
  assert.match(cases[0].Selected_Products__c, /1. A'1 \| Example \| Active\n2. manual/);
});

test("New Opportunity and Case use one all-or-none composite with the correct reference", async (t) => {
  const service = express();
  let received;
  service.post("/services/data/v64.0/composite", express.json(), (req, res) => {
    received = req.body;
    res.json({ compositeResponse: [
      { referenceId: "newOpportunity", httpStatusCode: 201, body: { success: true, id: opened } },
      { referenceId: "designCase", httpStatusCode: 201, body: { success: true, id } },
    ] });
  });
  const instanceUrl = await listen(t, service);
  const conn = new jsforce.Connection({ version: "64.0", instanceUrl, accessToken: "offline" });
  assert.equal(await createCase(conn, createNew, "012000000000001"), id);
  assert.equal(received.allOrNone, true);
  assert.equal(received.compositeRequest[0].body.Probability, 0);
  assert.equal(received.compositeRequest[1].body.Opportunity__c, "@{newOpportunity.id}");
  assert.equal(received.compositeRequest[1].body.Probability__c, "0");
});

test("HTTP 200 composite rollback and unsuccessful create never report success", async (t) => {
  const conn = { requestPost: async () => ({ compositeResponse: [
    { referenceId: "newOpportunity", httpStatusCode: 400, body: [{ errorCode: "PROCESSING_HALTED" }] },
    { referenceId: "designCase", httpStatusCode: 400, body: [{ errorCode: "FIELD_CUSTOM_VALIDATION_EXCEPTION" }] },
  ] }) };
  const url = await listen(t, mockApp(conn));
  assert.equal((await post(url, createNew)).status, 422);
  await assert.rejects(createCase({ sobject: () => ({ create: async () => ({ success: false }) }) }, valid));
  assert.throws(() => parseSubmission(JSON.stringify({ ...createNew, probability: "oops" }), []));
});

test("Product search pages and deduplicates, short opportunity terms are skipped, Amount stays private", async (t) => {
  const queries = [];
  const conn = {
    query: async (q) => {
      queries.push(q);
      return q.includes("FROM Opportunity") ? { records: [{ Id: opened, Name: "Sample", Amount: 10 }] }
        : { records: [{ Item_No4__c: "X" }], nextRecordsUrl: "/page2" };
    },
    queryMore: async (url) => {
      assert.equal(url, "/page2");
      return { records: [{ Item_No4__c: "X" }, { Item_No4__c: "Y" }] };
    },
  };
  const url = await listen(t, mockApp(conn));
  const origin = "http://localhost:5173";
  const result = await fetch(url + "/api/products", { headers: { origin } });
  assert.equal(result.headers.get("access-control-allow-origin"), origin);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(await result.json(), [{ itemNo: "X" }, { itemNo: "Y" }]);
  assert.deepEqual(await (await fetch(url + "/api/opportunities?q=a")).json(), []);
  const rows = await (await fetch(url + "/api/opportunities?q=" + encodeURIComponent("A_%'"))).json();
  assert.deepEqual(rows, [{ id: opened, name: "Sample" }]);
  assert.equal(queries.length, 2);
  assert.ok(queries[1].includes("A\\_\\%\\'"));
  assert.equal((await fetch(url + "/api/products", { headers: { origin: "https://unrelated.invalid" } })).status, 403);
});

test("6 MiB PDF travels as multipart binary to the right Case with original filename", async (t) => {
  const rest = express();
  let upload;
  rest.post("/services/data/v64.0/sobjects/ContentVersion", multer().single("VersionData"), (req, res) => {
    upload = { file: req.file, attributes: JSON.parse(req.body.entity_content), auth: req.get("authorization") };
    res.status(201).json({ success: true, id: "068000000000001" });
  });
  const instanceUrl = await listen(t, rest);
  const conn = { ...caseMock([]), version: "64.0", instanceUrl, accessToken: "offline" };
  const url = await listen(t, mockApp(conn));
  const result = await post(url, { ...valid, attachedDrawings: ["PDF"] }, [["plan.pdf", 6 * mib]]);
  assert.deepEqual((await result.json()).failedFiles, []);
  assert.equal(upload.file.size, 6 * mib);
  assert.equal(upload.attributes.PathOnClient, "plan.pdf");
  assert.equal(upload.attributes.FirstPublishLocationId, id);
  assert.equal(upload.auth, "Bearer offline");
});

test("Exact 50 MiB succeeds, 50 MiB + 1 and invalid uploads are rejected before any write", async (t) => {
  const cases = [], paths = [];
  const url = await listen(t, mockApp(caseMock(cases), {
    sendFile: async (_, __, file) => paths.push(file.path),
  }));
  const plans = { ...valid, attachedDrawings: ["CAD"] };
  const ok = await post(url, plans, [["plan.dwg", 50 * mib]]);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).failedFiles.length, 0);
  assert.equal(paths.length, 1);
  const large = await post(url, plans, [["too-big.dwg", 50 * mib + 1]]);
  assert.equal(large.status, 413);
  assert.match((await large.json()).message, /50 MB/);
  for (const files of [[["unsupported.txt", 2]], [["empty.pdf", 0]], Array(6).fill(["a.dwg", 6])]) {
    assert.equal((await post(url, plans, files)).status, 400);
  }
  assert.equal((await post(url, valid, [["plan.pdf", 8]])).status, 400);
  assert.equal(cases.length, 1);
  assert.ok(paths.every((path) => !existsSync(path)));
});

test("Partial upload keeps Case ID, attempts the remaining drawings and identifies only the failed file", async (t) => {
  const cases = [], uploads = [];
  const url = await listen(t, mockApp(caseMock(cases), {
    sendFile: async (_, ref, file) => {
      uploads.push([ref, file.originalname]);
      if (uploads.length === 2) throw new Error("mock upload error");
    },
  }));
  const files = ["a.pdf", "b.pdf", "c.dwg", "d.zip", "图纸.pdf"].map((name) => [name, 10]);
  const response = await post(url, { ...valid, attachedDrawings: ["PDF", "CAD"] }, files);
  const body = await response.json();
  assert.equal(body.caseId, id);
  assert.equal(cases.length, 1);
  assert.deepEqual(uploads, files.map(([name]) => [id, name]));
  assert.deepEqual(body.failedFiles, ["b.pdf"]);
  assert.match(body.message, /Do not submit/);
});

test("Auth failure is shared, throttled and sanitized across all three endpoints", async (t) => {
  let count = 0, time = 0;
  const sf = { Connection: class {
    async login() { count++; throw new Error("INVALID_LOGIN: private response body"); }
  } };
  const session = createSession({ SALESFORCE_USERNAME: "user", SALESFORCE_PASSWORD: "pass" }, sf, () => time);
  const url = await listen(t, mockApp(null, session));
  const responses = await Promise.all([fetch(url + "/api/products"), fetch(url + "/api/opportunities?q=qa"), post(url, valid)]);
  for (const response of responses) {
    assert.equal(response.status, 503);
    const result = await response.json();
    assert.equal(result.code, "SALESFORCE_AUTH");
    assert.doesNotMatch(JSON.stringify(result), /private|INVALID_LOGIN/i);
  }
  assert.equal(count, 1);
  time = 900_001;
  await assert.rejects(session.getSFConnection());
  assert.equal(count, 2);
});

test("Password login accepts optional token, joins concurrent calls and never replays writes", async () => {
  const passwords = [];
  const sf = { Connection: class {
    async login(_, password) { passwords.push(password); }
  } };
  const env = { SALESFORCE_USERNAME: "user", SALESFORCE_PASSWORD: "pass" };
  const s = createSession(env, sf);
  const list = await Promise.all([s.getSFConnection(), s.getSFConnection(), s.getSFConnection()]);
  assert.equal(list[0], list[1]);
  const expiry = Object.assign(new Error("expired"), { errorCode: "INVALID_SESSION_ID" });
  let reads = 0, writes = 0;
  assert.equal(await s.withConnection(() => { if (++reads === 1) throw expiry; return 1; }, { readOnly: true }), 1);
  await assert.rejects(s.withConnection(() => { writes++; throw expiry; }), { code: "INVALID_SESSION_ID" });
  assert.equal(writes, 1);
  await createSession({ ...env, SALESFORCE_SECURITY_TOKEN: "token" }, sf).getSFConnection();
  assert.deepEqual(passwords, ["pass", "pass", "passtoken"]);
});

test("OAuth uses My Domain and client credentials, refuses incomplete configuration without password fallback", async () => {
  const env = { SALESFORCE_CLIENT_ID: "client", SALESFORCE_CLIENT_SECRET: "secret",
    SALESFORCE_INSTANCE_URL: "https://example.my.salesforce.com/", SALESFORCE_USERNAME: "user", SALESFORCE_PASSWORD: "pass" };
  const sf = {
    OAuth2: class {
      constructor(options) { assert.equal(options.loginUrl, "https://example.my.salesforce.com"); }
      async requestToken(params) {
        assert.equal(params.grant_type, "client_credentials");
        return { instance_url: "https://example.my.salesforce.com", access_token: "mock" };
      }
    },
    Connection: class { constructor(options) { Object.assign(this, options); } },
  };
  assert.equal((await createSession(env, sf).getSFConnection()).accessToken, "mock");
  await assert.rejects(createSession({ ...env, SALESFORCE_CLIENT_SECRET: "" }, sf).getSFConnection(), { code: "OAUTH_CONFIGURATION" });
  await assert.rejects(createSession({}, sf).getSFConnection(), { code: "MISSING_CREDENTIALS" });
});
