// Explicit read-only smoke check. Not part of the offline npm test suite.
require("dotenv").config({ quiet: true });
const { getSFConnection } = require("./sfClient");

async function check() {
  const conn = await getSFConnection();
  const type = process.env.SALESFORCE_CASE_RECORD_TYPE_ID || "012Oa000005Rn6bIAC";
  const [cases, opportunities, files] = await Promise.all(
    ["Case", "Opportunity", "ContentVersion"].map((name) => conn.sobject(name).describe())
  );
  const checks = {
    caseCreate: cases.createable,
    lightingRecordType: cases.recordTypeInfos.some((rt) => rt.recordTypeId === type && rt.available && rt.active !== false),
    caseProductSummary: cases.fields.some((field) => field.name === "Selected_Products__c" && field.createable),
    opportunityCreate: opportunities.createable,
    fileUpload: files.createable,
  };
  await conn.query("SELECT Item_No4__c, Name, Status2__c FROM Product_ATP__c LIMIT 1");
  await conn.query("SELECT Id, Name, StageName, CloseDate FROM Opportunity LIMIT 1");
  console.table(checks);
  if (!Object.values(checks).every(Boolean)) process.exitCode = 1;
}

check().catch((error) => {
  const code = error.errorCode || error.code;
  console.error("Salesforce check failed:", /^[A-Z_0-9]{2,60}$/i.test(code || "") ? code : "CHECK_FAILED");
  process.exitCode = 1;
});
