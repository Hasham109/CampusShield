import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireRole } from "@/server/guard";
import { listStudentComplaints } from "@/server/complaints";
import { AnonBadge, fmt, StatusBadge } from "@/components/ui";

export default async function Page() {
  const user = await requireRole("STUDENT");
  const counts = await prisma.complaint.groupBy({
    by: ["status"],
    where: { owner: { is: { studentId: user.id } } },
    _count: { _all: true },
  });
  const n = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const recent = await listStudentComplaints(user, { page: "1" });
  return (
    <>
      <h1>Welcome, {user.name}</h1>
      <div className="grid">
        <div className="card stat-card">
          <div className="stat">{n("PENDING")}</div>
          <span className="muted">Pending</span>
        </div>
        <div className="card stat-card">
          <div className="stat">{n("IN_PROGRESS")}</div>
          <span className="muted">In progress</span>
        </div>
        <div className="card stat-card">
          <div className="stat">{n("RESOLVED")}</div>
          <span className="muted">Resolved</span>
        </div>
      </div>
      <p>
        <Link className="btn" href="/student/new">
          New complaint
        </Link>
      </p>
      <h2>Recent updates</h2>
      {recent.items.length === 0 ? (
        <div className="card empty">
          No complaints yet. <Link href="/student/new">Submit your first complaint.</Link>
        </div>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Recent complaints">
          <table>
            <thead>
              <tr>
                <th scope="col">Tracking ID</th>
                <th scope="col">Title</th>
                <th scope="col">Status</th>
                <th scope="col">Updated</th>
              </tr>
            </thead>
            <tbody>
              {recent.items.slice(0, 5).map((c) => (
                <tr key={c.id}>
                  <td data-label="Tracking ID">
                    <Link href={`/student/complaints/${c.id}`}>{c.trackingId}</Link>
                  </td>
                  <td data-label="Title">
                    {c.title} {c.isAnonymous && <AnonBadge />}
                  </td>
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
    </>
  );
}
