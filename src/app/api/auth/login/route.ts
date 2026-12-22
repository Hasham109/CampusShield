import { publicRoute, jsonBody } from "@/server/http";
import { loginStep1 } from "@/server/auth";

// Step 1 only: verifies the password and sends an OTP. NO session is created here.
export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody<{ email?: string; password?: string }>(req);
  const r = await loginStep1(String(b.email ?? ""), String(b.password ?? ""));
  return { ok: true, otpRequired: true, challengeId: r.challengeId };
});
