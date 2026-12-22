import Link from "next/link";
import { listAdminComplaints } from "@/server/complaints";
import { listActiveWardens, listCategories } from "@/server/admin";
import { AnonBadge, fmt, Pager, StatusBadge } from "@/components/ui";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const [res, cats, wardens] = await Promise.all([listAdminComplaints(q), listCategories(), listActiveWardens()]);
  return (
    <>
      <h1>All complaints</h1>
      <form className="filters" method="get">
        <div>
          <label htmlFor="trackingId">Tracking ID</label>
          <input id="trackingId" name="trackingId" defaultValue={q.trackingId ?? ""} />
        </div>
        <div>
          <label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={q.status ?? ""}>
            <option value="">All</option>
            <option value="PENDING">Pending</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="RESOLVED">Resolved</option>
          </select>
        </div>
        <div>
          <label htmlFor="categoryId">Category</label>
          <select id="categoryId" name="categoryId" defaultValue={q.categoryId ?? ""}>
            <option value="">All</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="wardenId">Assignee</label>
          <select id="wardenId" name="wardenId" defaultValue={q.wardenId ?? ""}>
            <option value="">Any</option>
            {wardens.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <button type="submit">Filter</button>
      </form>
      {res.items.length === 0 ? (
        <div className="card empty">No complaints match.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tracking ID</th>
                <th>Title</th>
                <th>Category</th>
                <th>Status</th>
                <th>Assignee</th>
                <th>Submitted</th>
              </tr>
            </thead>
            <tbody>
              {res.items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/admin/complaints/${c.id}`}>{c.trackingId}</Link>
                  </td>
                  <td>
                    {c.title} {c.isAnonymous && <AnonBadge />}
                  </td>
                  <td>{c.category.name}</td>
                  <td>
                    <StatusBadge status={c.status} />
                  </td>
                  <td>{c.currentWarden?.name ?? "�"}</td>
                  <td>{fmt(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager
        base="/admin/complaints"
        {...res}
        params={{ trackingId: q.trackingId, status: q.status, categoryId: q.categoryId, wardenId: q.wardenId }}
      />
    </>
  );
}
