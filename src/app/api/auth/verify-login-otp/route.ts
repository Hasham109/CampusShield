import { NextResponse } from "next/server";
import { publicRoute, jsonBody } from "@/server/http";
import { verifyLoginOtp } from "@/server/auth";
import { HOME_BY_ROLE, setSessionCookie } from "@/server/session";

export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody<{ challengeId?: string; code?: string }>(req);
  const { user, session } = await verifyLoginOtp(String(b.challengeId ?? ""), String(b.code ?? ""));
  await setSessionCookie(session.token, session.expiresAt);
  return NextResponse.json({ ok: true, redirect: HOME_BY_ROLE[user.role] });
});
