import Link from "next/link";
import { prisma } from "@/lib/db";
import { buildReport } from "@/server/admin";

export default async function Page() {
  const r = await buildReport({});
  const unassigned = await prisma.complaint.count({ where: { currentWardenId: null, status: { not: "RESOLVED" } } });
  return (
    <>
      <h1>Admin dashboard</h1>
      <div className="grid">
        <div className="card stat-card">
          <div className="stat">{r.total}</div>
          <span className="muted">Total complaints</span>
        </div>
        <div className="card stat-card">
          <div className="stat">{r.byStatus.PENDING}</div>
          <span className="muted">Pending</span>
        </div>
        <div className="card stat-card">
          <div className="stat">{r.byStatus.IN_PROGRESS}</div>
          <span className="muted">In progress</span>
        </div>
        <div className="card stat-card">
          <div className="stat">{r.byStatus.RESOLVED}</div>
          <span className="muted">Resolved</span>
        </div>
        <div className="card stat-card">
          <div className="stat">{unassigned}</div>
          <Link href="/admin/unassigned">Need assignment</Link>
        </div>
      </div>
      <div className="row">
        <Link className="btn secondary" href="/admin/unassigned">
          Assign complaints
        </Link>
        <Link className="btn secondary" href="/admin/reports">
          Reports
        </Link>
        <Link className="btn secondary" href="/admin/audit">
          Audit logs
        </Link>
        <Link className="btn secondary" href="/admin/users">
          Users
        </Link>
      </div>
    </>
  );
}
