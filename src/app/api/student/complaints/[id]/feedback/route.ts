import { z } from "zod";
import { authed, jsonBody } from "@/server/http";
import { submitFeedback } from "@/server/complaints";
import { badRequest } from "@/server/errors";

const feedbackBody = z.object({ rating: z.unknown(), comment: z.string().optional() }).strict();

export const POST = authed(["STUDENT"], async ({ req, user, params }) => {
  const p = feedbackBody.safeParse(await jsonBody(req));
  if (!p.success) throw badRequest("Invalid feedback request");
  await submitFeedback(user, params.id, p.data.rating, p.data.comment);
  return { ok: true };
});
