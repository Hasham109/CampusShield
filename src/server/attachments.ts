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

function stripJpegMetadata(buf: Buffer): Buffer {
  const parts: Buffer[] = [buf.subarray(0, 2)]; // SOI
  let pos = 2;
  while (pos < buf.length) {
    if (buf[pos] !== 0xff) throw badRequest("Invalid or corrupted JPEG image", { attachment: "Invalid image" });
    while (pos < buf.length && buf[pos] === 0xff) pos++;
    if (pos >= buf.length) break;
    const marker = buf[pos++];
    if (marker === 0x00) continue;
    // SOS (0xDA) or EOI (0xD9): keep rest of stream verbatim.
    if (marker === 0xda || marker === 0xd9) {
      parts.push(Buffer.from([0xff, marker]), buf.subarray(pos));
      return Buffer.concat(parts);
    }
    // Standalone markers (RST0..RST7, TEM) have no length field.
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(Buffer.from([0xff, marker]));
      continue;
    }
    if (pos + 2 > buf.length) throw badRequest("Invalid or corrupted JPEG image", { attachment: "Invalid image" });
    const segLen = buf.readUInt16BE(pos);
    if (segLen < 2 || pos + segLen > buf.length) {
      throw badRequest("Invalid or corrupted JPEG image", { attachment: "Invalid image" });
    }
    // Strip APP1..APP15 (EXIF/GPS/XMP/IPTC) and COM (comments); keep APP0 (JFIF) and image frame/tables.
    const strip = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!strip) {
      parts.push(Buffer.from([0xff, marker]), buf.subarray(pos, pos + segLen));
    }
    pos += segLen;
  }
  return Buffer.concat(parts);
}

const PNG_DROP_CHUNKS = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);

function stripPngMetadata(buf: Buffer): Buffer {
  const parts: Buffer[] = [buf.subarray(0, 8)]; // PNG signature
  let pos = 8;
  while (pos < buf.length) {
    if (pos + 12 > buf.length) throw badRequest("Invalid or corrupted PNG image", { attachment: "Invalid image" });
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString("ascii");
    const end = pos + 12 + len;
    if (end > buf.length) throw badRequest("Invalid or corrupted PNG image", { attachment: "Invalid image" });
    if (!PNG_DROP_CHUNKS.has(type)) {
      parts.push(buf.subarray(pos, end));
    }
    pos = end;
    if (type === "IEND") break;
  }
  return Buffer.concat(parts);
}

function stripWebpMetadata(buf: Buffer): Buffer {
  if (buf.length < 12) throw badRequest("Invalid or corrupted WebP image", { attachment: "Invalid image" });
  const chunks: Buffer[] = [];
  let pos = 12;
  while (pos < buf.length) {
    if (pos + 8 > buf.length) throw badRequest("Invalid or corrupted WebP image", { attachment: "Invalid image" });
    const fourCC = buf.subarray(pos, pos + 4).toString("ascii");
    const size = buf.readUInt32LE(pos + 4);
    const paddedSize = size + (size & 1);
    const end = pos + 8 + paddedSize;
    if (end > buf.length) throw badRequest("Invalid or corrupted WebP image", { attachment: "Invalid image" });
    if (fourCC !== "EXIF" && fourCC !== "XMP ") {
      const chunk = Buffer.from(buf.subarray(pos, end));
      // Clear EXIF (bit 3 = 0x08) and XMP (bit 2 = 0x04) flags in VP8X extended header.
      if (fourCC === "VP8X" && size >= 4) {
        chunk[8] = chunk[8] & ~0x0c;
      }
      chunks.push(chunk);
    }
    pos = end;
  }
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(4 + body.length, 4);
  header.write("WEBP", 8, "ascii");
  return Buffer.concat([header, body]);
}

/** Removes EXIF/GPS/XMP/comment metadata so anonymous evidence photos cannot leak device/location details. */
export function stripImageMetadata(buf: Buffer, image: DetectedImage): Buffer {
  if (image.mime === "image/jpeg") return stripJpegMetadata(buf);
  if (image.mime === "image/png") return stripPngMetadata(buf);
  return stripWebpMetadata(buf);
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
  const rawBuffer = Buffer.from(await file.arrayBuffer());
  if (rawBuffer.length > env().UPLOAD_MAX_BYTES)
    throw badRequest("The image is too large.", { attachment: "Image too large" });
  const image = detectImage(rawBuffer);
  if (!image) throw badRequest("Only JPEG, PNG or WebP images are accepted.", { attachment: "Unsupported file type" });
  const buffer = stripImageMetadata(rawBuffer, image);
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
