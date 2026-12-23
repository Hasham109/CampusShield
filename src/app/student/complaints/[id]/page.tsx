import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/server/guard";
import { getStudentComplaint } from "@/server/complaints";
import { ApiForm } from "@/components/ApiForm";
import { AnonBadge, fmt, StatusBadge, Timeline } from "@/components/ui";
import { AppError } from "@/server/errors";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole("STUDENT");
  const { id } = await params;
  const c = await getStudentComplaint(user, id).catch((e) => {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const feedbackThisCycle = c.feedback.find((f) => f.cycle === c.resolutionCycle);
  return (
    <>
      <p>
        <Link href="/student/complaints">← My complaints</Link>
      </p>
      <h1>
        {c.title} {c.isAnonymous && <AnonBadge />}
      </h1>
      <div className="card">
        <p>
          <strong>Tracking ID:</strong> {c.trackingId} · <StatusBadge status={c.status} />
        </p>
        <p className="muted small">
          Category: {c.category.name} · Submitted {fmt(c.createdAt)} · Last update {fmt(c.updatedAt)}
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
      <h2>History</h2>
      <div className="card">
        <Timeline items={c.history} />
      </div>

      {c.status === "RESOLVED" && (
        <>
          <h2>Resolution feedback</h2>
          {feedbackThisCycle ? (
            <div className="card">
              <p>
                You rated this resolution <strong>{feedbackThisCycle.rating}/5</strong>.
              </p>
              {feedbackThisCycle.comment && <p>{feedbackThisCycle.comment}</p>}
            </div>
          ) : (
            <div className="card">
              <ApiForm endpoint={`/api/student/complaints/${c.id}/feedback`} submitLabel="Submit feedback">
                <fieldset style={{ border: 0, padding: 0 }}>
                  <legend>Rating</legend>
                  <div className="row">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <label key={n} style={{ margin: 0, fontWeight: 400 }}>
                        <input type="radio" name="rating" value={n} required /> {n}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label htmlFor="comment">
                  Comment <span className="hint">(optional)</span>
                </label>
                <textarea id="comment" name="comment" maxLength={1000} />
              </ApiForm>
            </div>
          )}
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Not satisfied?</h2>
            <p className="small muted">
              Reopening returns the complaint to Pending. Your history and any feedback are kept.
            </p>
            <ApiForm
              endpoint={`/api/student/complaints/${c.id}/reopen`}
              submitLabel="Reopen complaint"
              secondary
              confirmMessage="Reopen this complaint and return it to Pending?"
            >
              <label htmlFor="reason">Reason</label>
              <textarea id="reason" name="reason" maxLength={1000} required />
            </ApiForm>
          </div>
        </>
      )}
      {c.feedback.filter((f) => f.cycle !== c.resolutionCycle).length > 0 && (
        <p className="muted small">
          Earlier feedback is preserved:{" "}
          {c.feedback
            .filter((f) => f.cycle !== c.resolutionCycle)
            .map((f) => `${f.rating}/5`)
            .join(", ")}
        </p>
      )}
    </>
  );
}
