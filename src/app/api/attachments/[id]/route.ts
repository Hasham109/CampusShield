import { authed } from "@/server/http";
import { authorizeAttachment } from "@/server/complaints";
import { readUpload } from "@/server/attachments";
import { notFound } from "@/server/errors";

export const GET = authed(["STUDENT", "WARDEN", "ADMIN"], async ({ user, params }) => {
  const a = await authorizeAttachment(user, params.id);
  let buf: Buffer;
  if (a.data) {
    buf = a.data;
  } else {
    try {
      buf = await readUpload(a.storageKey);
    } catch {
      throw notFound("Attachment file is no longer available");
    }
  }
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": a.mimeType,
      "Content-Disposition": `inline; filename="${a.fileName.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});
