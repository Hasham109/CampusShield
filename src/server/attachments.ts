import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { env } from "@/lib/env";
import { badRequest } from "./errors";

export const UPLOAD_DIR = () =>
  process.env.VERCEL === "1"
    ? path.join("/tmp", "campusshield-uploads")
    : path.join(process.cwd(), "storage", "uploads");

export type DetectedImage = { mime: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp" };

/** Detect the real type from magic bytes; the filename and browser-declared MIME are never trusted. */
export function detectImage(buf: Buffer): DetectedImage | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { mime: "image/jpeg", ext: "jpg" };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { mime: "image/png", ext: "png" };
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return { mime: "image/webp", ext: "webp" };
  return null;
}

export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "image";
  const cleaned = base
    .replace(/[^A-Za-z0-9._ -]/g, "_")
    .replace(/\.{2,}/g, ".")
    .slice(0, 80);
  return cleaned || "image";
}

export type ValidatedUpload = { buffer: Buffer; image: DetectedImage; displayName: string };

export async function validateUpload(file: File): Promise<ValidatedUpload> {
  if (file.size > env().UPLOAD_MAX_BYTES) {
    throw badRequest(
      `The image is too large. Maximum size is ${Math.round(env().UPLOAD_MAX_BYTES / 1024 / 1024)} MB.`,
      { attachment: "Image too large" },
    );
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length > env().UPLOAD_MAX_BYTES)
    throw badRequest("The image is too large.", { attachment: "Image too large" });
  const image = detectImage(buffer);
  if (!image) throw badRequest("Only JPEG, PNG or WebP images are accepted.", { attachment: "Unsupported file type" });
  return { buffer, image, displayName: sanitizeFileName(file.name) };
}

/** Random storage key; files live outside /public and are only served through an authorized route. */
export async function saveUpload(u: ValidatedUpload): Promise<string> {
  const key = `${randomUUID()}.${u.image.ext}`;
  await mkdir(UPLOAD_DIR(), { recursive: true });
  await writeFile(path.join(UPLOAD_DIR(), key), u.buffer, { flag: "wx" });
  return key;
}

export async function readUpload(key: string): Promise<Buffer> {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key)) throw new Error("bad key");
  return readFile(path.join(UPLOAD_DIR(), key));
}
