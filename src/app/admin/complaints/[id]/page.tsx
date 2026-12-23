import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/server/guard";
import { getAdminComplaint } from "@/server/complaints";
import { listActiveWardens } from "@/server/admin";
import { StaffComplaintView } from "@/components/StaffComplaintView";
import { ApiForm } from "@/components/ApiForm";
import { fmt } from "@/components/ui";
import { AppError } from "@/server/errors";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole("ADMIN");
  const { id } = await params;
  const c = await getAdminComplaint(user, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const wardens = await listActiveWardens();
  const reassign = !!c.currentWarden;
  return (
    <>
      <p>
        <Link href="/admin/complaints">← All complaints</Link>
      </p>
      <StaffComplaintView c={c} statusEndpoint={`/api/admin/complaints/${c.id}/status`} />
      <h2>Assignment</h2>
      <div className="card">
        <ApiForm
          endpoint={`/api/admin/complaints/${c.id}/${reassign ? "reassign" : "assign"}`}
          submitLabel={reassign ? "Reassign" : "Assign"}
          confirmMessage={reassign ? "Reassign this complaint to another Warden?" : undefined}
        >
          <label htmlFor="wardenId">{reassign ? "Reassign to" : "Assign to"}</label>
          <select id="wardenId" name="wardenId" required defaultValue="">
            <option value="" disabled>
              Choose a Warden…
            </option>
            {wardens
              .filter((w) => w.id !== c.currentWarden?.id)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
          </select>
          {reassign && (
            <>
              <label htmlFor="reason">
                Reason <span className="hint">(optional)</span>
              </label>
              <input id="reason" name="reason" maxLength={500} />
            </>
          )}
        </ApiForm>
        <h3>Assignment history</h3>
        {c.assignments.length === 0 ? (
          <p className="muted">Never assigned.</p>
        ) : (
          <ul>
            {c.assignments.map((a, i) => (
              <li key={i}>
                {a.warden?.name ?? "Deleted warden"} — from {fmt(a.assignedAt)}
                {a.endedAt ? ` to ${fmt(a.endedAt)}` : " (current)"}
                {a.reassignmentReason ? ` · ${a.reassignmentReason}` : ""}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
