import { authed, jsonBody } from "@/server/http";
import { assignComplaint } from "@/server/admin";

export const POST = authed(["ADMIN"], async ({ req, user, params }) => {
  const b = await jsonBody<{ wardenId?: string; reason?: string }>(req);
  await assignComplaint(user, params.id, String(b.wardenId ?? ""), b.reason);
  return { ok: true };
});
