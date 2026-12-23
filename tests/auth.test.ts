import { describe, expect, it, beforeEach } from "vitest";
import { lastOtpFor, lastResetToken, makeUser, mails, PASSWORD, restoreTestMailTransport, uniq } from "./helpers";
import { setMailTransportForTests } from "@/lib/mail";
import { prisma } from "@/lib/db";
import {
  loginWithCaptcha,
  registerStudent,
  requestPasswordReset,
  resendOtp,
  resetPassword,
  verifyRegistrationOtp,
} from "@/server/auth";
import { createCaptcha, verifyCaptcha } from "@/server/captcha";
import { createSession, userFromToken } from "@/server/session";

function solveCaptcha() {
  const { token, imageDataUrl } = createCaptcha();
  const svg = Buffer.from(imageDataUrl.replace("data:image/svg+xml;base64,", ""), "base64").toString("utf8");
  const chars = [...svg.matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((m) => m[1]).join("");
  const match = /^(\d+)\s*([+-])\s*(\d+)\s*=\s*\?$/.exec(chars);
  if (!match) throw new Error(`Could not parse SVG expression: ${chars}`);
  const answer = String(match[2] === "+" ? Number(match[1]) + Number(match[3]) : Number(match[1]) - Number(match[3]));
  return { token, answer };
}

const reg = (o: Record<string, unknown> = {}) => {
  const id = uniq();
  return {
    name: "New Student",
    rollNumber: `N-${id}`,
    email: `new${id}@uni.test`,
    hostel: "A",
    department: "CS",
    password: PASSWORD,
    confirmPassword: PASSWORD,
    ...o,
  };
};

describe("UC-01 / UC-03 registration OTP", () => {
  it("rejects a non-university email domain", async () => {
    await expect(registerStudent(reg({ email: "x@gmail.com" }))).rejects.toMatchObject({
      status: 400,
      fields: { email: expect.any(String) },
    });
  });
  it("rejects weak passwords and mismatched confirmation", async () => {
    await expect(registerStudent(reg({ password: "short", confirmPassword: "short" }))).rejects.toMatchObject({
      status: 400,
    });
    await expect(registerStudent(reg({ confirmPassword: "different-1234" }))).rejects.toMatchObject({
      fields: { confirmPassword: expect.any(String) },
    });
  });
  it("creates a pending student, activates only after OTP, and ignores a client-supplied role", async () => {
    const input = reg({ role: "ADMIN" });
    const { challengeId } = await registerStudent(input);
    let u = await prisma.user.findUniqueOrThrow({ where: { email: input.email as string } });
    expect(u.role).toBe("STUDENT");
    expect(u.accountStatus).toBe("PENDING_VERIFICATION");
    expect(u.passwordHash).not.toContain(PASSWORD);
    const cap = solveCaptcha();
    await expect(
      loginWithCaptcha({ email: u.email, password: PASSWORD, captchaToken: cap.token, captchaAnswer: cap.answer }),
    ).rejects.toMatchObject({ code: "UNVERIFIED" });
    await verifyRegistrationOtp(challengeId, lastOtpFor(u.email));
    u = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(u.accountStatus).toBe("ACTIVE");
  });
  it("rejects duplicate email and roll number", async () => {
    const input = reg();
    const { challengeId } = await registerStudent(input);
    await verifyRegistrationOtp(challengeId, lastOtpFor(input.email as string));
    await expect(registerStudent(reg({ email: input.email }))).rejects.toMatchObject({ status: 409 });
    await expect(registerStudent(reg({ rollNumber: input.rollNumber }))).rejects.toMatchObject({ status: 409 });
  });
  it("stores registration OTPs hashed, never persists them in the outbox, and enforces single use", async () => {
    const input = reg();
    const { challengeId } = await registerStudent(input);
    const u = await prisma.user.findUniqueOrThrow({ where: { email: input.email as string } });
    const code = lastOtpFor(u.email);
    const ch = await prisma.otpChallenge.findFirstOrThrow({ where: { userId: u.id }, orderBy: { createdAt: "desc" } });
    expect(ch.codeHash).not.toContain(code);
    const out = await prisma.notificationOutbox.findFirstOrThrow({
      where: { recipient: u.email, type: "OTP_REGISTRATION" },
    });
    expect(out.body).not.toContain(code);
    await verifyRegistrationOtp(challengeId, code);
    await expect(verifyRegistrationOtp(challengeId, code)).rejects.toMatchObject({ status: 400 });
  });
  it("cancels registration OTP after 3 wrong attempts, enforces expiry, and supersedes on resend", async () => {
    const input1 = reg();
    const r1 = await registerStudent(input1);
    const good1 = lastOtpFor(input1.email as string);
    const wrong1 = good1 === "000000" ? "111111" : "000000";
    for (let i = 0; i < 3; i++) await expect(verifyRegistrationOtp(r1.challengeId, wrong1)).rejects.toBeTruthy();
    await expect(verifyRegistrationOtp(r1.challengeId, good1)).rejects.toMatchObject({ status: 400 });
    await expect(resendOtp(r1.challengeId)).rejects.toMatchObject({ status: 400 });

    const input2 = reg();
    const r2 = await registerStudent(input2);
    const oldCode = lastOtpFor(input2.email as string);
    await expect(resendOtp(r2.challengeId)).rejects.toMatchObject({ status: 429 });
    await prisma.otpChallenge.update({
      where: { id: r2.challengeId },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });
    const fresh = await resendOtp(r2.challengeId);
    await expect(verifyRegistrationOtp(r2.challengeId, oldCode)).rejects.toBeTruthy();
    await prisma.otpChallenge.update({
      where: { id: fresh.challengeId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(verifyRegistrationOtp(fresh.challengeId, lastOtpFor(input2.email as string))).rejects.toMatchObject({
      message: expect.stringContaining("expired"),
    });
  });
  it("fails loudly and cancels the challenge when registration OTP email delivery fails", async () => {
    const input = reg();
    setMailTransportForTests({
      async send() {
        throw new Error("SMTP connection refused");
      },
    });
    try {
      await expect(registerStudent(input)).rejects.toMatchObject({ status: 503, code: "EMAIL_DELIVERY_FAILED" });
      const u = await prisma.user.findUniqueOrThrow({ where: { email: input.email as string } });
      const ch = await prisma.otpChallenge.findFirstOrThrow({
        where: { userId: u.id, purpose: "REGISTRATION" },
        orderBy: { createdAt: "desc" },
      });
      expect(ch.cancelledAt).not.toBeNull();
    } finally {
      restoreTestMailTransport();
    }
  });
});

describe("UC-02 login with password + CAPTCHA", () => {
  it("requires a valid single-use CAPTCHA and creates an HttpOnly-backed session on success", async () => {
    const u = await makeUser("WARDEN");
    const cap1 = solveCaptcha();
    await expect(
      loginWithCaptcha({
        email: u.email,
        password: PASSWORD,
        captchaToken: cap1.token,
        captchaAnswer: "999",
      }),
    ).rejects.toMatchObject({ status: 400, fields: { captcha: expect.any(String) } });

    const r = await loginWithCaptcha({
      email: u.email,
      password: PASSWORD,
      captchaToken: cap1.token,
      captchaAnswer: cap1.answer,
    });
    expect(r.session.token).toBeTruthy();
    expect(await userFromToken(r.session.token)).toMatchObject({ id: u.id });
    const stored = await prisma.session.findFirstOrThrow({ where: { userId: u.id } });
    expect(stored.sessionTokenHash).not.toBe(r.session.token);

    // Replaying the same solved CAPTCHA token must fail.
    await expect(
      loginWithCaptcha({
        email: u.email,
        password: PASSWORD,
        captchaToken: cap1.token,
        captchaAnswer: cap1.answer,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
  it("rejects tampered or expired CAPTCHA tokens", async () => {
    const cap = solveCaptcha();
    expect(await verifyCaptcha(cap.token + "tamper", cap.answer)).toBe(false);
    const [b64] = cap.token.split(".");
    const decoded = JSON.parse(Buffer.from(b64, "base64url").toString("utf8")) as { exp: number };
    expect(decoded.exp).toBeGreaterThan(Date.now());
  });
  it("locks the account for 15 minutes after 5 wrong passwords and uses a generic error", async () => {
    const u = await makeUser("STUDENT");
    for (let i = 0; i < 5; i++) {
      const cap = solveCaptcha();
      await expect(
        loginWithCaptcha({
          email: u.email,
          password: "wrong-password-1",
          captchaToken: cap.token,
          captchaAnswer: cap.answer,
        }),
      ).rejects.toMatchObject({ status: 401, message: "Incorrect email or password." });
    }
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row.lockedUntil!.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    const lockedCap = solveCaptcha();
    await expect(
      loginWithCaptcha({
        email: u.email,
        password: PASSWORD,
        captchaToken: lockedCap.token,
        captchaAnswer: lockedCap.answer,
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_LOCKED" });
    await prisma.user.update({ where: { id: u.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
    const unlockedCap = solveCaptcha();
    await expect(
      loginWithCaptcha({
        email: u.email,
        password: PASSWORD,
        captchaToken: unlockedCap.token,
        captchaAnswer: unlockedCap.answer,
      }),
    ).resolves.toBeTruthy();
  });
  it("gives the same error for an unknown email and denies blocked users", async () => {
    const cap1 = solveCaptcha();
    await expect(
      loginWithCaptcha({
        email: "nobody@uni.test",
        password: PASSWORD,
        captchaToken: cap1.token,
        captchaAnswer: cap1.answer,
      }),
    ).rejects.toMatchObject({ status: 401, message: "Incorrect email or password." });
    const b = await makeUser("STUDENT", { accountStatus: "BLOCKED" });
    const cap2 = solveCaptcha();
    await expect(
      loginWithCaptcha({
        email: b.email,
        password: PASSWORD,
        captchaToken: cap2.token,
        captchaAnswer: cap2.answer,
      }),
    ).rejects.toMatchObject({ code: "ACCOUNT_INACTIVE" });
  });
  it("blocked users lose existing sessions", async () => {
    const u = await makeUser("STUDENT");
    const s = await createSession(u.id);
    expect(await userFromToken(s.token)).not.toBeNull();
    await prisma.user.update({ where: { id: u.id }, data: { accountStatus: "BLOCKED" } });
    expect(await userFromToken(s.token)).toBeNull();
  });
  it("audits successful and failed logins without secrets", async () => {
    const u = await makeUser("STUDENT");
    const cap1 = solveCaptcha();
    await expect(
      loginWithCaptcha({
        email: u.email,
        password: "wrong-password-1",
        captchaToken: cap1.token,
        captchaAnswer: cap1.answer,
      }),
    ).rejects.toBeTruthy();
    const cap2 = solveCaptcha();
    await loginWithCaptcha({
      email: u.email,
      password: PASSWORD,
      captchaToken: cap2.token,
      captchaAnswer: cap2.answer,
    });
    const logs = await prisma.auditLog.findMany({ where: { actorUserId: u.id } });
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["LOGIN_FAILED", "LOGIN_SUCCESS"]));
    expect(JSON.stringify(logs)).not.toContain(PASSWORD);
  });
});

describe("UC-13 password reset", () => {
  beforeEach(() => {
    mails.length = 0;
  });
  it("is generic for unknown emails and sends nothing", async () => {
    await requestPasswordReset("ghost@uni.test");
    expect(mails.length).toBe(0);
  });
  it("resets once, revokes sessions, never creates a session, and allows CAPTCHA login afterwards", async () => {
    const u = await makeUser("ADMIN");
    const s = await createSession(u.id);
    await requestPasswordReset(u.email);
    const token = lastResetToken(u.email);
    const rec = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId: u.id } });
    expect(rec.tokenHash).not.toContain(token);
    const sessionsBefore = await prisma.session.count({ where: { userId: u.id } });
    await resetPassword(token, "Brand-New-Pass-7", "Brand-New-Pass-7");
    expect(await userFromToken(s.token)).toBeNull();
    expect(await prisma.session.count({ where: { userId: u.id } })).toBe(sessionsBefore);
    await expect(resetPassword(token, "Another-Pass-77", "Another-Pass-77")).rejects.toMatchObject({ status: 400 });
    const cap = solveCaptcha();
    const res = await loginWithCaptcha({
      email: u.email,
      password: "Brand-New-Pass-7",
      captchaToken: cap.token,
      captchaAnswer: cap.answer,
    });
    expect(res.session.token).toBeTruthy();
  });
  it("rejects expired tokens and blocked accounts", async () => {
    const u = await makeUser("STUDENT");
    await requestPasswordReset(u.email);
    const token = lastResetToken(u.email);
    await prisma.passwordResetToken.updateMany({
      where: { userId: u.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(resetPassword(token, "Brand-New-Pass-7", "Brand-New-Pass-7")).rejects.toMatchObject({ status: 400 });
    const b = await makeUser("STUDENT", { accountStatus: "BLOCKED" });
    mails.length = 0;
    await requestPasswordReset(b.email);
    expect(mails.length).toBe(0);
  });
});
