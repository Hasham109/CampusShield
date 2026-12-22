import { publicRoute, jsonBody } from "@/server/http";
import { verifyRegistrationOtp } from "@/server/auth";

export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody<{ challengeId?: string; code?: string }>(req);
  await verifyRegistrationOtp(String(b.challengeId ?? ""), String(b.code ?? ""));
  return { ok: true };
});
