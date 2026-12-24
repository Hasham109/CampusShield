import { clientIp, publicRoute, jsonBody } from "@/server/http";
import { resendOtp } from "@/server/auth";

export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody<{ challengeId?: unknown }>(req);
  const r = await resendOtp(b.challengeId, clientIp(req));
  return { ok: true, challengeId: r.challengeId };
});
