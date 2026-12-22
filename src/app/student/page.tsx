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
        <div className="card">
          <div className="stat">{n("PENDING")}</div>Pending
        </div>
        <div className="card">
          <div className="stat">{n("IN_PROGRESS")}</div>In progress
        </div>
        <div className="card">
          <div className="stat">{n("RESOLVED")}</div>Resolved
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
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tracking ID</th>
                <th>Title</th>
                <th>Status</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {recent.items.slice(0, 5).map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/student/complaints/${c.id}`}>{c.trackingId}</Link>
                  </td>
                  <td>
                    {c.title} {c.isAnonymous && <AnonBadge />}
                  </td>
                  <td>
                    <StatusBadge status={c.status} />
                  </td>
                  <td>{fmt(c.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
