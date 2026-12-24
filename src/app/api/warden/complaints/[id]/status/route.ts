import { z } from "zod";
import { authed, jsonBody } from "@/server/http";
import { updateComplaintStatus } from "@/server/complaints";
import { badRequest } from "@/server/errors";

const statusBody = z.object({ status: z.string(), remark: z.string() }).strict();

export const PATCH = authed(["WARDEN"], async ({ req, user, params }) => {
  const p = statusBody.safeParse(await jsonBody(req));
  if (!p.success) throw badRequest("Invalid status update request");
  await updateComplaintStatus(user, params.id, p.data.status, p.data.remark);
  return { ok: true };
});
