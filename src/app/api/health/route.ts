import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const cfg = env();
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json(
      {
        ok: true,
        db: "connected",
        emailProvider: cfg.EMAIL_PROVIDER,
        smtpConfigured:
          cfg.EMAIL_PROVIDER !== "smtp" ||
          Boolean(cfg.SMTP_HOST && cfg.SMTP_PORT && cfg.SMTP_USER && cfg.SMTP_PASSWORD),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error("Health check failed:", e instanceof Error ? e.message : "unknown");
    return NextResponse.json(
      { ok: false, error: "Service unavailable" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
