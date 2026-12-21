const env = import.meta.env || {};
const base = (env.VITE_API_BASE_URL ||
  (env.DEV ? "http://localhost:4000" : "https://lighting-design-web-form.onrender.com")).replace(/\/$/, "");

export const apiUrl = (path) => `${base}/api/${path}`;
export const draftKey = "lighting-design-form-draft";
export const acceptedTypes = ".pdf,.dwg,.jpg,.jpeg,.png,.svg,.zip,.rar";
export const maxFiles = 5;
export const maxSize = 50 * 1024 * 1024;
export const sportsAreas = ["Sports Lighting - Outdoors", "Sports Lighting - Indoors"];
export const defaults = {
  role: "", address: { line1: "" }, contactName: "", projectName: "", contractor: "",
  activeTender: "", linkToOpportunity: "", opportunityExists: "", opportunityId: "",
  opportunitySearchName: "", probability: "", salesTerritory: "", estimatedValue: "",
  estimatedSupplyDate: "", dropdown: "", size: { length: "", width: "", height: "" },
  reflectance: { ceiling: "70", wall: "50", floor: "20" },
  workplaneHeight: "", illuminance: "", emergency: "", luminaireType: "",
  standardRequired: "", control: "", products: [{ itemNo: "" }], otherInfo: "",
  attachedDrawings: [], drawingFiles: [], needsFiles: false,
};

export function fileError(files) {
  if (files.length > maxFiles) return "You can upload up to 5 files. Remove a file or choose fewer files.";
  for (const file of files) {
    if (!acceptedTypes.split(",").some((ext) => file.name.toLowerCase().endsWith(ext))) {
      return `${file.name} is not supported. Choose a PDF, DWG, JPG, PNG, SVG, ZIP or RAR file.`;
    }
    if (!file.size) return `${file.name} is empty. Choose another file.`;
    if (file.size > maxSize) return `${file.name} exceeds 50 MB. Choose a smaller file.`;
  }
  return "";
}

export function firstIncomplete(values) {
  const filled = (value) => typeof value === "string" && value.trim();
  const yesNo = (value) => value === "Yes" || value === "No";
  if (!filled(values.role) || !filled(values.address?.line1)) return 1;
  if (!filled(values.contractor) || !yesNo(values.activeTender) ||
      !yesNo(values.linkToOpportunity) || !filled(values.dropdown) ||
      (sportsAreas.includes(values.dropdown) && !filled(values.sportsArea))) return 2;
  if (values.linkToOpportunity === "Yes") {
    if (!yesNo(values.opportunityExists)) return 2;
    if (values.opportunityExists === "Yes" && !filled(values.opportunityId)) return 2;
    if (values.opportunityExists === "No" && (
      !filled(values.businessdivision) || !filled(values.opportunityname) ||
      !filled(values.closedate) || !filled(values.stage) ||
      values.probability == null || values.probability === "" || !Number.isFinite(+values.probability) ||
      +values.probability < 0 || +values.probability > 100)) return 2;
  }
  const types = values.attachedDrawings;
  if (!yesNo(values.emergency) || !filled(values.control) || !Array.isArray(types) ||
      !types.length || values.needsFiles ||
      (types.includes("None Provided") && (types.length > 1 || values.drawingFiles?.length))) return 3;
  return 4;
}

export function loadDraft() {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey));
    if (saved?.values && Number.isInteger(saved.step) && saved.step >= 1 && saved.step <= 4) {
      const values = { ...defaults, ...saved.values, drawingFiles: [] };
      if (!Array.isArray(values.products) || values.products.some((p) => typeof p?.itemNo !== "string")) {
        values.products = defaults.products;
      }
      if (!Array.isArray(values.attachedDrawings)) values.attachedDrawings = [];
      if (!values.address || typeof values.address !== "object") values.address = defaults.address;
      return { values, step: Math.min(saved.step, firstIncomplete(values)) };
    }
  } catch { /* Storage may be disabled or contain an older, unreadable draft. */ }
  return { step: 1, values: defaults };
}

export function saveDraft(step, form) {
  try {
    const { drawingFiles, ...values } = form;
    values.needsFiles = !!(drawingFiles?.length || form.needsFiles);
    localStorage.setItem(draftKey, JSON.stringify({ step, values }));
  } catch { /* The live form remains usable in memory. */ }
}

export function clearDraft() {
  try { localStorage.removeItem(draftKey); } catch { /* Storage may be disabled. */ }
}

export function submissionBody(form) {
  const { drawingFiles, needsFiles: _needsFiles, ...values } = form;
  const body = new FormData();
  body.append("jsonData", JSON.stringify(values));
  for (const file of drawingFiles || []) body.append("drawingFiles", file);
  return body;
}
