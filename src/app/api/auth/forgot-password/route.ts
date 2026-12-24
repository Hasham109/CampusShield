import { clientIp, publicRoute, jsonBody } from "@/server/http";
import { requestPasswordReset } from "@/server/auth";

export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody<{ email?: unknown }>(req);
  await requestPasswordReset(b.email, clientIp(req));
  // Always the same response: never reveals whether the account exists.
  return { ok: true, message: "If an account exists for that email, a reset link has been sent." };
});
