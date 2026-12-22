import { describe, expect, it, beforeEach } from "vitest";
import { lastOtpFor, lastResetToken, makeUser, mails, PASSWORD, restoreTestMailTransport, uniq } from "./helpers";
import { setMailTransportForTests } from "@/lib/mail";
import { prisma } from "@/lib/db";
import {
  loginStep1,
  registerStudent,
  requestPasswordReset,
  resendOtp,
  resetPassword,
  verifyLoginOtp,
  verifyRegistrationOtp,
} from "@/server/auth";
import { createSession, userFromToken } from "@/server/session";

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

describe("UC-01 registration", () => {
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
    await expect(loginStep1(u.email, PASSWORD)).rejects.toMatchObject({ code: "UNVERIFIED" });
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
});

describe("UC-02/03 login with OTP", () => {
  it("password alone never creates a session; OTP completes login; OTP is single-use", async () => {
    const u = await makeUser("WARDEN");
    const before = await prisma.session.count({ where: { userId: u.id } });
    const { challengeId } = await loginStep1(u.email, PASSWORD);
    expect(await prisma.session.count({ where: { userId: u.id } })).toBe(before);
    const code = lastOtpFor(u.email);
    const r = await verifyLoginOtp(challengeId, code);
    expect(r.session.token).toBeTruthy();
    expect(await userFromToken(r.session.token)).toMatchObject({ id: u.id });
    await expect(verifyLoginOtp(challengeId, code)).rejects.toMatchObject({ status: 400 });
    const stored = await prisma.session.findFirstOrThrow({ where: { userId: u.id } });
    expect(stored.sessionTokenHash).not.toBe(r.session.token);
  });
  it("stores OTPs hashed and never persists them in the outbox", async () => {
    const u = await makeUser("STUDENT");
    await loginStep1(u.email, PASSWORD);
    const code = lastOtpFor(u.email);
    const ch = await prisma.otpChallenge.findFirstOrThrow({ where: { userId: u.id }, orderBy: { createdAt: "desc" } });
    expect(ch.codeHash).not.toContain(code);
    const out = await prisma.notificationOutbox.findFirstOrThrow({ where: { recipient: u.email, type: "OTP_LOGIN" } });
    expect(out.body).not.toContain(code);
  });
  it("cancels the challenge after 3 wrong codes, even if the right code follows", async () => {
    const u = await makeUser("STUDENT");
    const { challengeId } = await loginStep1(u.email, PASSWORD);
    const good = lastOtpFor(u.email);
    const wrong = good === "000000" ? "111111" : "000000";
    for (let i = 0; i < 3; i++) await expect(verifyLoginOtp(challengeId, wrong)).rejects.toBeTruthy();
    await expect(verifyLoginOtp(challengeId, good)).rejects.toMatchObject({ status: 400 });
    await expect(resendOtp(challengeId)).rejects.toMatchObject({ status: 400 });
  });
  it("rejects an expired OTP", async () => {
    const u = await makeUser("STUDENT");
    const { challengeId } = await loginStep1(u.email, PASSWORD);
    await prisma.otpChallenge.update({ where: { id: challengeId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(verifyLoginOtp(challengeId, lastOtpFor(u.email))).rejects.toMatchObject({
      message: expect.stringContaining("expired"),
    });
  });
  it("a new challenge supersedes the old one (resend cooldown enforced)", async () => {
    const u = await makeUser("STUDENT");
    const { challengeId } = await loginStep1(u.email, PASSWORD);
    const oldCode = lastOtpFor(u.email);
    await expect(resendOtp(challengeId)).rejects.toMatchObject({ status: 429 });
    await prisma.otpChallenge.update({
      where: { id: challengeId },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });
    const fresh = await resendOtp(challengeId);
    await expect(verifyLoginOtp(challengeId, oldCode)).rejects.toBeTruthy();
    await expect(verifyLoginOtp(fresh.challengeId, lastOtpFor(u.email))).resolves.toBeTruthy();
  });
  it("locks the account for 15 minutes after 5 wrong passwords and uses a generic error", async () => {
    const u = await makeUser("STUDENT");
    for (let i = 0; i < 5; i++)
      await expect(loginStep1(u.email, "wrong-password-1")).rejects.toMatchObject({
        status: 401,
        message: "Incorrect email or password.",
      });
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row.lockedUntil!.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
    await expect(loginStep1(u.email, PASSWORD)).rejects.toMatchObject({ code: "ACCOUNT_LOCKED" });
    await prisma.user.update({ where: { id: u.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
    await expect(loginStep1(u.email, PASSWORD)).resolves.toBeTruthy();
  });
  it("gives the same error for an unknown email and denies blocked users", async () => {
    await expect(loginStep1("nobody@uni.test", PASSWORD)).rejects.toMatchObject({
      status: 401,
      message: "Incorrect email or password.",
    });
    const b = await makeUser("STUDENT", { accountStatus: "BLOCKED" });
    await expect(loginStep1(b.email, PASSWORD)).rejects.toMatchObject({ code: "ACCOUNT_INACTIVE" });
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
    await expect(loginStep1(u.email, "wrong-password-1")).rejects.toBeTruthy();
    const { challengeId } = await loginStep1(u.email, PASSWORD);
    await verifyLoginOtp(challengeId, lastOtpFor(u.email));
    const logs = await prisma.auditLog.findMany({ where: { actorUserId: u.id } });
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["LOGIN_FAILED", "LOGIN_SUCCESS"]));
    expect(JSON.stringify(logs)).not.toContain(PASSWORD);
  });
  it("fails loudly and cancels the challenge when OTP email delivery fails", async () => {
    const u = await makeUser("STUDENT");
    setMailTransportForTests({
      async send() {
        throw new Error("SMTP connection refused");
      },
    });
    try {
      await expect(loginStep1(u.email, PASSWORD)).rejects.toMatchObject({ status: 503, code: "EMAIL_DELIVERY_FAILED" });
      const ch = await prisma.otpChallenge.findFirstOrThrow({
        where: { userId: u.id, purpose: "LOGIN" },
        orderBy: { createdAt: "desc" },
      });
      expect(ch.cancelledAt).not.toBeNull();
    } finally {
      restoreTestMailTransport();
    }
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
  it("resets once, revokes sessions, never creates a session, and still requires OTP", async () => {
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
    const { challengeId } = await loginStep1(u.email, "Brand-New-Pass-7");
    expect(challengeId).toBeTruthy();
    expect(await prisma.session.count({ where: { userId: u.id } })).toBe(sessionsBefore);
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
