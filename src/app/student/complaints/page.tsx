import Link from "next/link";
import { requireRole } from "@/server/guard";
import { listStudentComplaints } from "@/server/complaints";
import { listCategories } from "@/server/admin";
import { AnonBadge, fmt, Pager, StatusBadge } from "@/components/ui";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireRole("STUDENT");
  const q = await searchParams;
  const [res, cats] = await Promise.all([
    listStudentComplaints(user, { status: q.status, categoryId: q.categoryId, page: q.page }),
    listCategories(),
  ]);
  return (
    <>
      <h1>My complaints</h1>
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
        <div className="card empty">
          No complaints yet. <Link href="/student/new">Submit a complaint.</Link>
        </div>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="My complaints">
          <table>
            <thead>
              <tr>
                <th scope="col">Tracking ID</th>
                <th scope="col">Title</th>
                <th scope="col">Category</th>
                <th scope="col">Status</th>
                <th scope="col">Submitted</th>
              </tr>
            </thead>
            <tbody>
              {res.items.map((c) => (
                <tr key={c.id}>
                  <td data-label="Tracking ID">
                    <Link href={`/student/complaints/${c.id}`}>{c.trackingId}</Link>
                  </td>
                  <td data-label="Title">
                    {c.title} {c.isAnonymous && <AnonBadge />}
                  </td>
                  <td data-label="Category">{c.category.name}</td>
                  <td data-label="Status">
                    <StatusBadge status={c.status} />
                  </td>
                  <td data-label="Submitted">{fmt(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager base="/student/complaints" {...res} params={{ status: q.status, categoryId: q.categoryId }} />
    </>
  );
}
