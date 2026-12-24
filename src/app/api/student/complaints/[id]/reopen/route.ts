import { z } from "zod";
import { authed, jsonBody } from "@/server/http";
import { reopenComplaint } from "@/server/complaints";
import { badRequest } from "@/server/errors";

const reopenBody = z.object({ reason: z.string() }).strict();

export const POST = authed(["STUDENT"], async ({ req, user, params }) => {
  const p = reopenBody.safeParse(await jsonBody(req));
  if (!p.success) throw badRequest("Invalid reopen request");
  await reopenComplaint(user, params.id, p.data.reason);
  return { ok: true };
});
