import { authed, jsonBody } from "@/server/http";
import { reopenComplaint } from "@/server/complaints";

export const POST = authed(["STUDENT"], async ({ req, user, params }) => {
  const b = await jsonBody<{ reason?: unknown }>(req);
  await reopenComplaint(user, params.id, b.reason);
  return { ok: true };
});
