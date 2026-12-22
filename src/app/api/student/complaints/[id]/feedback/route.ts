import { authed, jsonBody } from "@/server/http";
import { submitFeedback } from "@/server/complaints";

export const POST = authed(["STUDENT"], async ({ req, user, params }) => {
  const b = await jsonBody<{ rating?: unknown; comment?: unknown }>(req);
  await submitFeedback(user, params.id, b.rating, b.comment);
  return { ok: true };
});
