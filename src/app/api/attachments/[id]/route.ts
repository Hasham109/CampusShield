import { authed } from "@/server/http";
import { authorizeAttachment } from "@/server/complaints";
import { readUpload } from "@/server/attachments";

export const GET = authed(["STUDENT", "WARDEN", "ADMIN"], async ({ user, params }) => {
  const a = await authorizeAttachment(user, params.id);
  const buf = await readUpload(a.storageKey);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": a.mimeType,
      "Content-Disposition": `inline; filename="${a.fileName.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});
