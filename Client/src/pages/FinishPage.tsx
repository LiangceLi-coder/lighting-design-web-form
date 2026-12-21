export default function FinishPage({ result, onReturnHome }) {
  const incomplete = result.failedFiles?.length > 0;
  return (
    <div className="form-page">
      <div className="form-panel animate-fade" style={{ textAlign: "center" }}>
        <h2 className="section-title">
          {incomplete ? "Case Created – Check Attachments" : "Submission Successful"}
        </h2>
        <p className="helper-text">Case ID: {result.caseId}</p>
        <p className={incomplete ? "form-warning" : "helper-text"}>{result.message}</p>
        {incomplete && (
          <ul aria-label="Files to check">
            {result.failedFiles.map((name, i) => <li key={i}>{name}</li>)}
          </ul>
        )}
        <div className="action-row" style={{ justifyContent: "center" }}>
          <button type="button" className="btn-accent" onClick={onReturnHome}>Return To Form</button>
        </div>
      </div>
    </div>
  );
}
