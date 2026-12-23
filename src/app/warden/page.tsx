import Link from "next/link";
import { requireRole } from "@/server/guard";
import { listWardenComplaints } from "@/server/complaints";
import { listCategories } from "@/server/admin";
import { AnonBadge, fmt, Pager, StatusBadge } from "@/components/ui";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireRole("WARDEN");
  const q = await searchParams;
  const [res, cats] = await Promise.all([listWardenComplaints(user, q), listCategories()]);
  return (
    <>
      <h1>Assigned complaints</h1>
      <form className="filters" method="get">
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
        <button type="submit">Filter</button>
      </form>
      {res.items.length === 0 ? (
        <div className="card empty">No complaints are assigned to you right now.</div>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Assigned complaints">
          <table>
            <thead>
              <tr>
                <th scope="col">Tracking ID</th>
                <th scope="col">Title</th>
                <th scope="col">Category</th>
                <th scope="col">Status</th>
                <th scope="col">Updated</th>
              </tr>
            </thead>
            <tbody>
              {res.items.map((c) => (
                <tr key={c.id}>
                  <td data-label="Tracking ID">
                    <Link href={`/warden/complaints/${c.id}`}>{c.trackingId}</Link>
                  </td>
                  <td data-label="Title">
                    {c.title} {c.isAnonymous && <AnonBadge />}
                  </td>
                  <td data-label="Category">{c.category.name}</td>
                  <td data-label="Status">
                    <StatusBadge status={c.status} />
                  </td>
                  <td data-label="Updated">{fmt(c.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager base="/warden" {...res} params={{ status: q.status, categoryId: q.categoryId }} />
    </>
  );
}
