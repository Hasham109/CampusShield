import { NextResponse } from "next/server";
import { publicRoute } from "@/server/http";
import { createCaptcha } from "@/server/captcha";

export const dynamic = "force-dynamic";

export const GET = publicRoute(async () => {
  const challenge = createCaptcha();
  return NextResponse.json(challenge, { headers: { "Cache-Control": "no-store" } });
});
