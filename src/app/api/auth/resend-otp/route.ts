import { publicRoute, jsonBody } from "@/server/http";
import { resendOtp } from "@/server/auth";

export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody<{ challengeId?: string }>(req);
  const r = await resendOtp(String(b.challengeId ?? ""));
  return { ok: true, challengeId: r.challengeId };
});
