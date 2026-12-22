import { authed } from "@/server/http";
import { clearSessionCookie, revokeSession } from "@/server/session";
import { audit } from "@/lib/audit";

export const POST = authed(["STUDENT", "WARDEN", "ADMIN"], async ({ user }) => {
  await revokeSession(user.sessionId);
  await clearSessionCookie();
  await audit({ actorUserId: user.id, action: "LOGOUT", entityType: "User", entityId: user.id });
  return { ok: true };
});
