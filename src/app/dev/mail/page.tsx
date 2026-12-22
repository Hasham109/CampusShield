import { notFound } from "next/navigation";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { DEV_MAIL_DIR } from "@/lib/mail";

export const dynamic = "force-dynamic";

/** Development-only mail catcher. Returns 404 in production. */
export default async function Page() {
  if (process.env.NODE_ENV === "production" || process.env.EMAIL_PROVIDER !== "development") notFound();
  const files = (await readdir(DEV_MAIL_DIR).catch(() => [] as string[])).sort().reverse().slice(0, 30);
  const mails = await Promise.all(
    files.map(
      async (f) =>
        JSON.parse(await readFile(path.join(DEV_MAIL_DIR, f), "utf8")) as {
          to: string;
          subject: string;
          body: string;
          at: string;
        },
    ),
  );
  return (
    <>
      <h1>Dev mail inbox</h1>
      <div className="alert info">
        Development only. Messages are written to storage/dev-mail instead of being sent.
      </div>
      {mails.length === 0 && <div className="card empty">No messages yet.</div>}
      {mails.map((m, i) => (
        <div className="card" key={i}>
          <div className="small muted">
            {m.at} � to {m.to}
          </div>
          <strong>{m.subject}</strong>
          <p style={{ whiteSpace: "pre-wrap" }}>{m.body}</p>
        </div>
      ))}
    </>
  );
}
