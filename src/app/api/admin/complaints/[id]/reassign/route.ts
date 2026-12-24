import { z } from "zod";
import { authed, jsonBody } from "@/server/http";
import { assignComplaint } from "@/server/admin";
import { badRequest } from "@/server/errors";

const reassignBody = z.object({ wardenId: z.string(), reason: z.string().optional() }).strict();

export const POST = authed(["ADMIN"], async ({ req, user, params }) => {
  const p = reassignBody.safeParse(await jsonBody(req));
  if (!p.success) throw badRequest("Invalid reassignment request");
  await assignComplaint(user, params.id, p.data.wardenId, p.data.reason);
  return { ok: true };
});
