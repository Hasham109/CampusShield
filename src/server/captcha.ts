import { createHmac, randomInt, randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";

const CAPTCHA_TTL_MS = 5 * 60_000;

function sign(payloadB64: string): string {
  return createHmac("sha256", env().SESSION_SECRET).update(`captcha:${payloadB64}`).digest("base64url");
}

function answerHash(id: string, answer: string): string {
  return createHmac("sha256", env().SESSION_SECRET).update(`captcha-ans:${id}:${answer}`).digest("hex");
}

function renderMathSvg(expression: string): string {
  const chars = expression.split("");
  const width = 180;
  const height = 52;
  const lines = Array.from({ length: 4 }, () => {
    const x1 = randomInt(0, 40);
    const y1 = randomInt(5, height - 5);
    const x2 = randomInt(width - 40, width);
    const y2 = randomInt(5, height - 5);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#9aa6c2" stroke-width="1.2" opacity="0.65"/>`;
  }).join("");

  const glyphs = chars
    .map((ch, idx) => {
      const x = 18 + idx * 19 + randomInt(-2, 3);
      const y = 34 + randomInt(-4, 5);
      const rot = randomInt(-12, 13);
      return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="monospace" font-size="22" font-weight="700" fill="#10204d">${ch}</text>`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" rx="8" fill="#eef3fc"/>${lines}${glyphs}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

export function createCaptcha(): { token: string; imageDataUrl: string } {
  const id = randomUUID();
  const a = randomInt(4, 20);
  const b = randomInt(1, 15);
  const useAdd = randomInt(0, 2) === 0 || a < b;
  const expr = useAdd ? `${a} + ${b}` : `${a} - ${b}`;
  const answer = String(useAdd ? a + b : a - b);
  const payload = { id, h: answerHash(id, answer), exp: Date.now() + CAPTCHA_TTL_MS };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return {
    token: `${payloadB64}.${sign(payloadB64)}`,
    imageDataUrl: renderMathSvg(`${expr} = ?`),
  };
}

/** Verifies HMAC signature, expiry, answer, and single-use replay protection. */
export async function verifyCaptcha(token: string, rawAnswer: string): Promise<boolean> {
  if (!token || typeof rawAnswer !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig || !safeEqual(sign(payloadB64), sig)) return false;

  let payload: { id?: string; h?: string; exp?: number };
  try {
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as {
      id?: string;
      h?: string;
      exp?: number;
    };
  } catch {
    return false;
  }
  if (!payload.id || !payload.h || typeof payload.exp !== "number" || payload.exp <= Date.now()) return false;

  const clean = rawAnswer.trim();
  if (!/^\d{1,3}$/.test(clean)) return false;
  if (!safeEqual(answerHash(payload.id, clean), payload.h)) return false;

  // Atomic single-use check: prevent replaying a solved token.
  try {
    await prisma.rateLimit.create({
      data: { key: `captcha:${payload.id}`, count: 1, windowStart: new Date() },
    });
    return true;
  } catch {
    return false;
  }
}
