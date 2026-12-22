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
        <div className="card">
          <div className="stat">{r.total}</div>Total complaints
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
        <div className="card">
          <div className="stat">{unassigned}</div>
          <Link href="/admin/unassigned">Need assignment</Link>
        </div>
      </div>
      <p>
        <Link href="/admin/reports">Reports</Link> � <Link href="/admin/audit">Audit logs</Link> �{" "}
        <Link href="/admin/users">Users</Link>
      </p>
    </>
  );
}
