import { listAuditLogs } from "@/server/admin";
import { fmt, Pager } from "@/components/ui";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const res = await listAuditLogs(q);
  return (
    <>
      <h1>Audit logs</h1>
      <form className="filters" method="get">
        <div>
          <label htmlFor="action">Action contains</label>
          <input id="action" name="action" defaultValue={q.action ?? ""} placeholder="LOGIN" />
        </div>
        <div>
          <label htmlFor="outcome">Outcome</label>
          <select id="outcome" name="outcome" defaultValue={q.outcome ?? ""}>
            <option value="">Any</option>
            <option>SUCCESS</option>
            <option>FAILURE</option>
            <option>DENIED</option>
          </select>
        </div>
        <div>
          <label htmlFor="from">From</label>
          <input id="from" name="from" type="date" defaultValue={q.from ?? ""} />
        </div>
        <div>
          <label htmlFor="to">To</label>
          <input id="to" name="to" type="date" defaultValue={q.to ?? ""} />
        </div>
        <button type="submit">Filter</button>
      </form>
      {res.items.length === 0 ? (
        <div className="card empty">No audit events match.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Actor</th>
                <th>Event</th>
                <th>Outcome</th>
                <th>Entity</th>
              </tr>
            </thead>
            <tbody>
              {res.items.map((a) => (
                <tr key={a.id}>
                  <td>{fmt(a.createdAt)}</td>
                  <td>{a.actor}</td>
                  <td>
                    {a.action}
                    {a.metadata ? <div className="small muted">{JSON.stringify(a.metadata)}</div> : null}
                  </td>
                  <td>{a.outcome}</td>
                  <td className="small">
                    {a.entityType}
                    {a.entityId ? ` ${a.entityId.slice(0, 8)}�` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager base="/admin/audit" {...res} params={{ action: q.action, outcome: q.outcome, from: q.from, to: q.to }} />
    </>
  );
}
