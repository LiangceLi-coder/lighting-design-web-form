import test from "node:test";
import assert from "node:assert/strict";
import {
  clearDraft, defaults, draftKey, fileError, firstIncomplete, loadDraft, maxSize,
  saveDraft, submissionBody,
} from "./src/form.js";

const data = {
  ...defaults, role: "Builder", address: { line1: "Test only" }, contractor: "Example",
  activeTender: "No", linkToOpportunity: "No", dropdown: "Warehouse areas",
  emergency: "No", control: "Dali", attachedDrawings: ["None Provided"],
};

test("Require fields from earlier steps even when restoring a draft", () => {
  assert.equal(firstIncomplete(data), 4);
  for (const key of ["role", "address"]) assert.equal(firstIncomplete({ ...data, [key]: "" }), 1);
  for (const key of ["activeTender", "contractor", "dropdown", "linkToOpportunity"]) {
    assert.equal(firstIncomplete({ ...data, [key]: "" }), 2);
  }
  for (const key of ["control", "emergency", "attachedDrawings"]) {
    assert.equal(firstIncomplete({ ...data, [key]: "" }), 3);
  }
  assert.equal(firstIncomplete({ ...data, dropdown: "Sports Lighting - Outdoors" }), 2);
  assert.equal(firstIncomplete({ ...data, dropdown: "Sports Lighting - Indoors", sportsArea: "Tennis" }), 4);
  assert.equal(firstIncomplete({ ...data, attachedDrawings: ["PDF", "None Provided"] }), 3);
  assert.equal(firstIncomplete({ ...data, drawingFiles: [{}] }), 3);
});

test("Opportunity branch, selection, stage and 0–100 inclusive", () => {
  const v = { ...data, linkToOpportunity: "Yes" };
  assert.equal(firstIncomplete(v), 2);
  assert.equal(firstIncomplete({ ...v, opportunityExists: "Yes" }), 2);
  assert.equal(firstIncomplete({ ...v, opportunityExists: "Yes", opportunityId: "006000000000001" }), 4);
  const create = { ...v, opportunityExists: "No", businessdivision: "Haneco", stage: "Request",
    opportunityname: "QA", closedate: "2027-02-28", probability: "0" };
  for (const p of [0, "0", "50.1", "100"]) assert.equal(firstIncomplete({ ...create, probability: p }), 4);
  for (const p of ["", "-1", "101", "NaN"]) assert.equal(firstIncomplete({ ...create, probability: p }), 2);
  assert.equal(firstIncomplete({ ...create, stage: "" }), 2);
});

test("Upload types, empty files, exact 50 MiB and five-file boundary", () => {
  const file = { name: "Drawing.PDF", size: maxSize };
  assert.equal(fileError(Array(5).fill(file)), "");
  assert.match(fileError(Array(6).fill(file)), /up to 5/);
  assert.match(fileError([{ ...file, size: maxSize + 1 }]), /50 MB/);
  assert.match(fileError([{ ...file, size: 0 }]), /empty/);
  assert.match(fileError([{ ...file, name: "a.txt" }]), /not supported/);
});

test("Multipart payload separates files and never posts draft-only flags", () => {
  const file = new File(["abc"], "test.dwg");
  const form = submissionBody({ ...data, attachedDrawings: ["CAD"], drawingFiles: [file] });
  const json = JSON.parse(form.get("jsonData"));
  assert.equal(json.drawingFiles, undefined);
  assert.equal(json.needsFiles, undefined);
  assert.equal(json.contractor, data.contractor);
  assert.equal(form.getAll("drawingFiles")[0].name, file.name);
});

test("Reload restores details, protects missing files and clears completed drafts", () => {
  const store = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key) => store.get(key), setItem: (key, v) => store.set(key, v),
    removeItem: (key) => store.delete(key),
  } });
  try {
    saveDraft(4, data);
    assert.equal(loadDraft().step, 4);
    saveDraft(4, { ...data, attachedDrawings: ["PDF"], drawingFiles: [new File(["abc"], "plans.pdf")] });
    assert.equal(store.get(draftKey).includes("plans.pdf"), false);
    const restored = loadDraft();
    assert.equal(restored.step, 3);
    assert.equal(restored.values.contractor, "Example");
    assert.equal(restored.values.needsFiles, true);
    saveDraft(3, restored.values);
    assert.equal(loadDraft().values.needsFiles, true);
    clearDraft();
    assert.equal(store.has(draftKey), false);
    store.set(draftKey, "broken");
    assert.equal(loadDraft().step, 1);
    saveDraft(4, { ...data, linkToOpportunity: "" });
    assert.equal(loadDraft().step, 2);
    saveDraft(5, data);
    assert.equal(loadDraft().step, 1);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});
