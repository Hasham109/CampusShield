import { clientIp, publicRoute, jsonBody } from "@/server/http";
import { verifyRegistrationOtp } from "@/server/auth";

export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody<{ challengeId?: unknown; code?: unknown }>(req);
  await verifyRegistrationOtp(b.challengeId, b.code, clientIp(req));
  return { ok: true };
});
