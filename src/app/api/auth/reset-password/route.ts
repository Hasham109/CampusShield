import { clientIp, publicRoute, jsonBody } from "@/server/http";
import { resetPassword } from "@/server/auth";

export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody<{ token?: unknown; password?: unknown; confirmPassword?: unknown }>(req);
  await resetPassword(b.token, b.password, b.confirmPassword, clientIp(req));
  return { ok: true };
});
