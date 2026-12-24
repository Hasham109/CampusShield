import { NextResponse } from "next/server";
import { clientIp, publicRoute, jsonBody } from "@/server/http";
import { loginWithCaptcha } from "@/server/auth";
import { HOME_BY_ROLE, setSessionCookie } from "@/server/session";

export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody(req);
  const { user, session } = await loginWithCaptcha(b, clientIp(req));
  await setSessionCookie(session.token, session.expiresAt);
  return NextResponse.json({ ok: true, redirect: HOME_BY_ROLE[user.role] });
});
