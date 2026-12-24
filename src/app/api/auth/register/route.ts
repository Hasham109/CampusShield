import { clientIp, publicRoute, jsonBody } from "@/server/http";
import { registerStudent } from "@/server/auth";

export const POST = publicRoute(async ({ req }) => {
  const r = await registerStudent(await jsonBody(req), clientIp(req));
  return { ok: true, challengeId: r.challengeId };
});
