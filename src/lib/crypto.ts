import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { env } from "./env";

/** Keyed hash for high-entropy secrets (session tokens, reset tokens). */
export function hashToken(token: string): string {
  return createHmac("sha256", env().SESSION_SECRET).update(token).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** OTP hash is bound to user + purpose so a hash cannot be replayed across contexts. */
export function hashOtp(code: string, userId: string, purpose: string): string {
  return createHmac("sha256", env().SESSION_SECRET).update(`${userId}:${purpose}:${code}`).digest("hex");
}

export function generateOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Non-sequential, human-friendly public tracking ID, e.g. CS-7K3M9QXD2P. */
export function generateTrackingId(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 10; i++) out += alphabet[randomInt(0, alphabet.length)];
  return `CS-${out}`;
}

export function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}
