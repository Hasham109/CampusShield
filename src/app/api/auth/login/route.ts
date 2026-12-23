import { NextResponse } from "next/server";
import { publicRoute, jsonBody } from "@/server/http";
import { loginWithCaptcha } from "@/server/auth";
import { HOME_BY_ROLE, setSessionCookie } from "@/server/session";

export const POST = publicRoute(async ({ req }) => {
  const b = await jsonBody<{ email?: string; password?: string; captchaToken?: string; captchaAnswer?: string }>(req);
  const { user, session } = await loginWithCaptcha({
    email: String(b.email ?? ""),
    password: String(b.password ?? ""),
    captchaToken: String(b.captchaToken ?? ""),
    captchaAnswer: String(b.captchaAnswer ?? ""),
  });
  await setSessionCookie(session.token, session.expiresAt);
  return NextResponse.json({ ok: true, redirect: HOME_BY_ROLE[user.role] });
});
