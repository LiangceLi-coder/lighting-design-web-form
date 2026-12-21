import React, { useRef, useState } from "react";
import { useFormContext } from "react-hook-form";
import { apiUrl, firstIncomplete, sportsAreas, submissionBody } from "../form";

const unknown = "Submission could not be confirmed. Check Salesforce before retrying to avoid creating a duplicate Case.";

export default function PreSubmissionChecklist({ onEdit, onSubmissionComplete }) {
  const { getValues } = useFormContext();
  const values = getValues();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const sports = sportsAreas.includes(values.dropdown);
  const rows = [
    ["Request source", values.role],
    ["Project name", values.projectName],
    ["Contractor", values.contractor],
    ["Active tender", values.activeTender],
    ["Opportunity", values.linkToOpportunity === "No" ? "No link" :
      values.opportunityExists === "Yes" ? values.opportunitySearchName : `Create – ${values.opportunityname}`],
    ["Estimated supply date", values.estimatedSupplyDate],
    ["Estimated value (Haneco)", values.estimatedValue],
    ["Area type", values.dropdown],
    ...(sports ? [["LDR category", values.sportsArea]] : []),
    ["Ceiling height (m)", values.size?.height],
    ["Emergency lighting", values.emergency],
    ["Lighting standards", values.standardRequired],
    ["Control", values.control],
    ["Preferred fittings", values.luminaireType],
    ["Products", values.products?.map((p) => p.itemNo).filter(Boolean).join(", ")],
    ["Drawing types", values.attachedDrawings?.join(", ")],
    ["Files", values.drawingFiles?.map((f) => f.name).join(", ") || "No files attached"],
  ];

  const submit = async (event) => {
    event.preventDefault();
    if (submitting.current) return;
    const form = getValues();
    const missing = firstIncomplete(form);
    if (missing < 4) return onEdit(missing);
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(apiUrl("lighting-design"), {
        method: "POST", body: submissionBody(form), signal: AbortSignal.timeout(600_000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success || !result.caseId) {
        setError(result?.message || (response.status === 413
          ? "The upload was too large. Check your drawings in Step 3." : unknown));
        return;
      }
      onSubmissionComplete(result);
    } catch {
      setError(unknown);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="form-page">
      <div className="form-panel animate-fade">
        <h2 className="section-title">Pre-submission Checklist</h2>
        <p className="helper-text">
          Check the details below. Include ceiling type and T-bar direction in Other Information if relevant.
          {sports && " For sports lighting, check pole heights, level of play and glare requirements."}
        </p>
        <dl className="form-grid grid-2">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="helper-text">{label}</dt>
              <dd className="font-medium">{value || "Not specified"}</dd>
            </div>
          ))}
        </dl>
        {error && (
          <div role="alert" className="form-warning">
            <strong>Submission not confirmed</strong>
            <p>{error}</p>
            <p>Your entries and files are still here. Keep this page open to retain your files.</p>
          </div>
        )}
        <div className="action-row">
          <button type="button" disabled={busy} className="btn-outline" onClick={() => onEdit(3)}>Back</button>
          <button type="submit" disabled={busy} className="btn-accent">
            {busy ? "Submitting..." : error ? "Retry submission" : "Submit"}
          </button>
        </div>
      </div>
    </form>
  );
}
