import { AnonBadge, fmt, StatusBadge, Timeline } from "@/components/ui";
import { ApiForm } from "@/components/ApiForm";
import type { getAdminComplaint } from "@/server/complaints";

type C = Awaited<ReturnType<typeof getAdminComplaint>>;

export function StaffComplaintView({ c, statusEndpoint }: { c: C; statusEndpoint: string }) {
  return (
    <>
      <h1>
        {c.title} {c.isAnonymous && <AnonBadge />}
      </h1>
      <div className="card">
        <p>
          <strong>{c.trackingId}</strong> · <StatusBadge status={c.status} /> · {c.category.name}
        </p>
        <p className="muted small">
          Submitted {fmt(c.createdAt)} · Updated {fmt(c.updatedAt)} · Assigned to:{" "}
          {c.currentWarden?.name ?? "nobody yet"}
        </p>
        <p>
          <strong>Complainant:</strong>{" "}
          {c.isAnonymous ? (
            <em>Identity withheld (anonymous complaint)</em>
          ) : c.requester ? (
            `${c.requester.name}${c.requester.rollNumber ? ` · ${c.requester.rollNumber}` : ""}${c.requester.hostel ? ` · ${c.requester.hostel}` : ""}`
          ) : (
            "Unknown"
          )}
        </p>
        <p style={{ whiteSpace: "pre-wrap" }}>{c.description}</p>
        {c.attachments.length > 0 && (
          <div className="attachment-grid">
            {c.attachments.map((a) => (
              <figure key={a.id} className="attachment-card">
                <a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/attachments/${a.id}`} alt={a.originalFileName} className="attachment-img" />
                </a>
                <figcaption className="small muted">
                  <a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer">
                    {a.originalFileName}
                  </a>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>
      <h2>Status history &amp; remarks</h2>
      <div className="card">
        <Timeline items={c.history} />
      </div>
      {c.status !== "RESOLVED" ? (
        <>
          <h2>Update status</h2>
          <div className="card">
            <ApiForm endpoint={statusEndpoint} method="PATCH" submitLabel="Save update">
              <label htmlFor="status">New status</label>
              <select id="status" name="status" defaultValue="IN_PROGRESS">
                <option value="IN_PROGRESS">In Progress</option>
                <option value="RESOLVED">Resolved</option>
              </select>
              <label htmlFor="remark">
                Remark <span className="hint">(visible to the student)</span>
              </label>
              <textarea id="remark" name="remark" maxLength={1000} required />
            </ApiForm>
          </div>
        </>
      ) : (
        <div className="alert info">This complaint is resolved. Only the student can reopen it.</div>
      )}
    </>
  );
}
