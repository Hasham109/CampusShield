import { buildReport, parseReportFilter } from "@/server/admin";

export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const q = await searchParams;
  const r = await buildReport(parseReportFilter(q));
  const pdf = `/api/admin/reports/export.pdf?${new URLSearchParams({ ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}) })}`;
  const max = Math.max(1, ...r.byCategory.map((c) => c.count));
  return (
    <>
      <h1>Reports</h1>
      <form className="filters" method="get">
        <div>
          <label htmlFor="from">Submitted from</label>
          <input id="from" name="from" type="date" defaultValue={q.from ?? ""} />
        </div>
        <div>
          <label htmlFor="to">to</label>
          <input id="to" name="to" type="date" defaultValue={q.to ?? ""} />
        </div>
        <button type="submit">Apply</button>{" "}
        <a className="btn secondary" href={pdf}>
          Export PDF
        </a>
      </form>
      {r.total === 0 ? (
        <div className="card empty">No complaints in this period.</div>
      ) : (
        <>
          <div className="grid">
            <div className="card">
              <div className="stat">{r.total}</div>Total
            </div>
            <div className="card">
              <div className="stat">{r.byStatus.PENDING}</div>Pending
            </div>
            <div className="card">
              <div className="stat">{r.byStatus.IN_PROGRESS}</div>In progress
            </div>
            <div className="card">
              <div className="stat">{r.byStatus.RESOLVED}</div>Resolved
            </div>
          </div>
          <h2>By category</h2>
          <div className="card">
            {r.byCategory.map((c) => (
              <div key={c.name}>
                <div className="row small">
                  <span>{c.name}</span>
                  <strong>{c.count}</strong>
                </div>
                <div className="bar" role="img" aria-label={`${c.name}: ${c.count}`}>
                  <span style={{ width: `${(c.count / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <h2>
            By Warden <span className="hint">(current assignee)</span>
          </h2>
          <div className="table-wrap">
            <table>
              <tbody>
                {r.byWarden.map((w) => (
                  <tr key={w.name}>
                    <td>{w.name}</td>
                    <td>{w.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2>Average resolution time</h2>
          <div className="card">
            {r.avgResolutionHours === null
              ? "No resolved complaints yet."
              : `${r.avgResolutionHours.toFixed(1)} hours across ${r.resolvedCount} complaint(s)`}
            <p className="small muted">
              Creation to first resolution; reopened complaints keep their first resolution time.
            </p>
          </div>
          <h2>Feedback</h2>
          <div className="card">
            {r.feedback.count === 0 ? (
              "No feedback yet."
            ) : (
              <>
                Average <strong>{r.feedback.average!.toFixed(2)}</strong> / 5 from {r.feedback.count} response(s)
                <ul>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <li key={n}>
                      {n}?: {r.feedback.distribution[n]}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
