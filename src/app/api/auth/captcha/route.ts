import { NextResponse } from "next/server";
import { clientIp, publicRoute } from "@/server/http";
import { createCaptcha } from "@/server/captcha";
import { rateLimit } from "@/lib/ratelimit";
import { tooMany } from "@/server/errors";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

export const GET = publicRoute(async ({ req }) => {
  const ip = clientIp(req);
  if (!(await rateLimit(`captcha-ip:${ip}`, 30, 300))) {
    await audit({ action: "CAPTCHA_RATE_LIMITED", outcome: "DENIED", metadata: { ip } });
    throw tooMany();
  }
  const challenge = createCaptcha();
  return NextResponse.json(challenge, { headers: { "Cache-Control": "no-store" } });
});
