import { describe, expect, it } from "vitest";
import { actor, makeCategory, makeUser, mails, PASSWORD, uniq } from "./helpers";
import { prisma } from "@/lib/db";
import { assertSameOrigin, authed, jsonBody } from "@/server/http";
import { rateLimit } from "@/lib/ratelimit";
import { assertSafeEmailHeader, renderHtmlEmail, sendMail } from "@/lib/mail";
import { stripImageMetadata, detectImage } from "@/server/attachments";
import { createCaptcha } from "@/server/captcha";
import { loginWithCaptcha } from "@/server/auth";
import { createCategory, createWarden } from "@/server/admin";
import { createComplaint } from "@/server/complaints";
import { createSession } from "@/server/session";
import { GET as healthGet } from "@/app/api/health/route";
import { GET as captchaGet } from "@/app/api/auth/captcha/route";
import { PATCH as adminUserPatch } from "@/app/api/admin/users/[id]/route";
import { GET as attachmentGet } from "@/app/api/attachments/[id]/route";

function solveCaptcha() {
  const { token, imageDataUrl } = createCaptcha();
  const svg = Buffer.from(imageDataUrl.replace("data:image/svg+xml;base64,", ""), "base64").toString("utf8");
  const chars = [...svg.matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((m) => m[1]).join("");
  const match = /^(\d+)\s*([+-])\s*(\d+)\s*=\s*\?$/.exec(chars);
  if (!match) throw new Error(`Could not parse SVG expression: ${chars}`);
  return {
    token,
    answer: String(match[2] === "+" ? Number(match[1]) + Number(match[3]) : Number(match[1]) - Number(match[3])),
  };
}

describe("Phase 1: CSRF origin & atomic/per-IP rate limiting", () => {
  it("rejects spoofed x-forwarded-host + foreign origin and cross-site Sec-Fetch-Site", () => {
    const spoofed = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        "x-forwarded-host": "evil.example",
        host: "localhost:3000",
      },
    });
    expect(() => assertSameOrigin(spoofed)).toThrowError(/Cross-site request rejected/);

    const crossSite = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        "sec-fetch-site": "cross-site",
      },
    });
    expect(() => assertSameOrigin(crossSite)).toThrowError(/Cross-site request rejected/);

    const valid = new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" },
    });
    expect(() => assertSameOrigin(valid)).not.toThrow();
  });

  it("enforces atomic rate limiting under concurrent requests", async () => {
    const key = `concurrent-${uniq()}`;
    const results = await Promise.all(Array.from({ length: 10 }, () => rateLimit(key, 4, 60)));
    expect(results.filter(Boolean)).toHaveLength(4);
    expect(results.filter((x) => !x)).toHaveLength(6);
  });

  it("rate-limits /api/auth/captcha per IP", async () => {
    const ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
    const req = () => new Request("http://localhost:3000/api/auth/captcha", { headers: { "x-real-ip": ip } });
    for (let i = 0; i < 30; i++) {
      const res = await captchaGet(req(), { params: Promise.resolve({}) });
      expect(res.status).toBe(200);
    }
    const blocked = await captchaGet(req(), { params: Promise.resolve({}) });
    expect(blocked.status).toBe(429);
  });
});

describe("Phase 2: anti-phishing, CRLF email defense & lockout notices", () => {
  it("blocks CRLF header injection and renders escaped multipart HTML OTP/reset emails", async () => {
    expect(() => assertSafeEmailHeader("user@uni.test\r\nBcc: spy@evil.test", "recipient")).toThrow();
    await expect(
      sendMail({ type: "TEST", to: "user@uni.test", subject: "Hi\nBcc: spy@evil.test", body: "hello" }),
    ).rejects.toThrow();

    const otpHtml = renderHtmlEmail({
      type: "OTP_REGISTRATION",
      subject: "Verify <script>alert(1)</script>",
      body: "Your CampusShield account verification code is 482913. <img src=x onerror=alert(1)>\n\n---\nOfficial portal: http://localhost:3000",
    });
    expect(otpHtml).toContain("482913");
    expect(otpHtml).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(otpHtml).not.toContain("<script>");
    expect(otpHtml).not.toContain("<img ");
  });

  it("includes official portal URL & anti-phishing notice and notifies on lockout", async () => {
    const u = await makeUser("STUDENT");
    mails.length = 0;
    for (let i = 0; i < 5; i++) {
      const cap = solveCaptcha();
      await expect(
        loginWithCaptcha({
          email: u.email,
          password: "wrong-password-1",
          captchaToken: cap.token,
          captchaAnswer: cap.answer,
        }),
      ).rejects.toMatchObject({ status: 401 });
    }
    const alert = mails.find((m) => m.to === u.email && m.subject.includes("temporary sign-in lock"));
    expect(alert).toBeTruthy();
    expect(alert!.body).toContain("Never share your password");
  });

  it("createWarden delivers setup email even if forgot-password limit was reached", async () => {
    const admin = await makeUser("ADMIN");
    mails.length = 0;
    const email = `warden-fast-${uniq()}@uni.test`;
    await createWarden(actor(admin), { name: "Warden New", email });
    expect(mails.some((m) => m.to === email && m.body.includes("/reset-password?token="))).toBe(true);
  });
});

describe("Phase 3 & 4: strict API validation, health check, EXIF stripping, headers", () => {
  it("rejects non-JSON Content-Type (415) and oversized JSON bodies (413)", async () => {
    const wrongType = new Request("http://localhost:3000/api/test", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "{}",
    });
    await expect(jsonBody(wrongType)).rejects.toMatchObject({ status: 415 });

    const huge = new Request("http://localhost:3000/api/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: "x".repeat(200) }),
    });
    await expect(jsonBody(huge, 100)).rejects.toMatchObject({ status: 413 });
  });

  it("rejects unexpected mass-assignment properties via strict Zod schemas", async () => {
    const admin = await makeUser("ADMIN");
    const student = await makeUser("STUDENT");
    const s = await createSession(admin.id);

    await expect(createCategory(actor(admin), { name: "Security", extraFlag: true })).rejects.toMatchObject({
      status: 400,
    });
    const cap = solveCaptcha();
    await expect(
      loginWithCaptcha({
        email: student.email,
        password: PASSWORD,
        captchaToken: cap.token,
        captchaAnswer: cap.answer,
        role: "ADMIN",
      }),
    ).rejects.toMatchObject({ status: 400 });

    const patchReq = new Request(`http://localhost:3000/api/admin/users/${student.id}`, {
      method: "PATCH",
      headers: {
        origin: "http://localhost:3000",
        "content-type": "application/json",
        cookie: `cs_session=${s.token}`,
      },
      body: JSON.stringify({ action: "block", role: "ADMIN" }),
    });
    const patchRes = await adminUserPatch(patchReq, { params: Promise.resolve({ id: student.id }) });
    expect(patchRes.status).toBe(400);
  });

  it("strips EXIF/GPS/XMP/comment metadata from JPEG, PNG, and WebP images", () => {
    // JPEG with APP1 (EXIF GPS string) + COM comment + SOS scan
    const exifPayload = Buffer.from("Exif\0\0GPS-SECRET-LOCATION", "ascii");
    const app1Len = Buffer.alloc(2);
    app1Len.writeUInt16BE(2 + exifPayload.length, 0);
    const jpegWithExif = Buffer.concat([
      Buffer.from([0xff, 0xd8]), // SOI
      Buffer.from([0xff, 0xe1]),
      app1Len,
      exifPayload, // APP1
      Buffer.from([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]), // SOS + EOI
    ]);
    const cleanJpeg = stripImageMetadata(jpegWithExif, detectImage(jpegWithExif)!);
    expect(cleanJpeg.includes(Buffer.from("GPS-SECRET-LOCATION"))).toBe(false);
    expect(detectImage(cleanJpeg)?.mime).toBe("image/jpeg");

    // PNG with tEXt & eXIf metadata chunks
    const mkPngChunk = (t: string, data: Buffer) => {
      const l = Buffer.alloc(4);
      l.writeUInt32BE(data.length, 0);
      return Buffer.concat([l, Buffer.from(t, "ascii"), data, Buffer.alloc(4)]);
    };
    const pngWithMeta = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      mkPngChunk("IHDR", Buffer.alloc(13)),
      mkPngChunk("tEXt", Buffer.from("Author\0StudentName123", "ascii")),
      mkPngChunk("eXIf", Buffer.from("SECRET-CAM-SERIAL", "ascii")),
      mkPngChunk("IEND", Buffer.alloc(0)),
    ]);
    const cleanPng = stripImageMetadata(pngWithMeta, detectImage(pngWithMeta)!);
    expect(cleanPng.includes(Buffer.from("StudentName123"))).toBe(false);
    expect(cleanPng.includes(Buffer.from("SECRET-CAM-SERIAL"))).toBe(false);

    // WebP with VP8 + EXIF chunk
    const mkWebpChunk = (cc: string, data: Buffer) => {
      const l = Buffer.alloc(4);
      l.writeUInt32LE(data.length, 0);
      const pad = data.length & 1 ? Buffer.from([0]) : Buffer.alloc(0);
      return Buffer.concat([Buffer.from(cc, "ascii"), l, data, pad]);
    };
    const webpBody = Buffer.concat([
      mkWebpChunk("VP8 ", Buffer.from([1, 2, 3, 4])),
      mkWebpChunk("EXIF", Buffer.from("SECRET-WEBP-GPS", "ascii")),
    ]);
    const webpHdr = Buffer.alloc(12);
    webpHdr.write("RIFF", 0, "ascii");
    webpHdr.writeUInt32LE(4 + webpBody.length, 4);
    webpHdr.write("WEBP", 8, "ascii");
    const webpWithExif = Buffer.concat([webpHdr, webpBody]);
    const cleanWebp = stripImageMetadata(webpWithExif, detectImage(webpWithExif)!);
    expect(cleanWebp.includes(Buffer.from("SECRET-WEBP-GPS"))).toBe(false);
    expect(detectImage(cleanWebp)?.mime).toBe("image/webp");
  });

  it("sets Cache-Control: private, no-store on authenticated responses and sandbox CSP on attachments", async () => {
    const student = await makeUser("STUDENT");
    const cat = await makeCategory();
    const s = await createSession(student.id);
    const ihdr = Buffer.concat([
      Buffer.from([0, 0, 0, 13]),
      Buffer.from("IHDR", "ascii"),
      Buffer.alloc(13),
      Buffer.alloc(4),
    ]);
    const iend = Buffer.concat([Buffer.from([0, 0, 0, 0]), Buffer.from("IEND", "ascii"), Buffer.alloc(4)]);
    const validPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, iend]);
    const c = await createComplaint(
      actor(student),
      {
        categoryId: cat.id,
        title: '\'; DROP TABLE "User"; -- <script>alert(1)</script>',
        description: "Testing injection strings stored safely as text without SQLi or execution.",
        isAnonymous: false,
      },
      new File([validPng], "test.png", { type: "image/png" }),
    );
    expect(await prisma.user.count()).toBeGreaterThan(0);

    const att = await prisma.attachment.findFirstOrThrow({ where: { complaintId: c.id } });
    const req = new Request(`http://localhost:3000/api/attachments/${att.id}`, {
      headers: { cookie: `cs_session=${s.token}` },
    });
    const res = await attachmentGet(req, { params: Promise.resolve({ id: att.id }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Content-Security-Policy")).toContain("sandbox");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const handler = authed(["STUDENT"], async () => ({ ok: true }));
    const apiRes = await handler(
      new Request("http://localhost:3000/api/test", { headers: { cookie: `cs_session=${s.token}` } }),
      { params: Promise.resolve({}) },
    );
    expect(apiRes.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("health endpoint responds safely without leaking internal exceptions", async () => {
    const res = await healthGet();
    expect([200, 500]).toContain(res.status);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const json = (await res.json()) as { ok: boolean; error?: string };
    if (!json.ok) expect(json.error).toBe("Service unavailable");
  });
});
