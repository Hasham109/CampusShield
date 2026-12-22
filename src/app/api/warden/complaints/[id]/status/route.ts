import { authed, jsonBody } from "@/server/http";
import { updateComplaintStatus } from "@/server/complaints";

export const PATCH = authed(["WARDEN"], async ({ req, user, params }) => {
  const b = await jsonBody<{ status?: string; remark?: string }>(req);
  await updateComplaintStatus(user, params.id, String(b.status ?? ""), String(b.remark ?? ""));
  return { ok: true };
});
