import { publicRoute, jsonBody } from "@/server/http";
import { resetPassword } from "@/server/auth";

export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody<{ token?: string; password?: string; confirmPassword?: string }>(req);
  await resetPassword(String(b.token ?? ""), String(b.password ?? ""), String(b.confirmPassword ?? ""));
  return { ok: true };
});
