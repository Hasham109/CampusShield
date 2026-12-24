import { z } from "zod";
import { prisma } from "@/lib/db";
import { allowedEmailDomains, env } from "@/lib/env";
import { generateOtp, hashOtp, hashToken, randomToken, safeEqual } from "@/lib/crypto";
import { hashPassword, passwordProblems, verifyPassword } from "@/lib/password";
import { audit } from "@/lib/audit";
import { antiPhishingNotice, sendMail } from "@/lib/mail";
import { rateLimit } from "@/lib/ratelimit";
import { AppError, badRequest, conflict, tooMany } from "./errors";
import { createSession, revokeAllSessions } from "./session";
import { verifyCaptcha } from "./captcha";
import type { OtpPurpose, User } from "@prisma/client";

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

export const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(100),
  rollNumber: z
    .string()
    .trim()
    .min(3, "Enter your roll number")
    .max(30)
    .regex(/^[A-Za-z0-9\-\/]+$/, "Letters, numbers, - and / only"),
  email: z.string().trim().email("Enter a valid email").max(254),
  hostel: z.string().trim().min(1, "Enter your hostel").max(100),
  department: z.string().trim().min(1, "Enter your department").max(100),
  password: z.string().max(128),
  confirmPassword: z.string().max(128),
});

const loginSchema = z
  .object({
    email: z.string().trim().max(254),
    password: z.string().max(128),
    captchaToken: z.string().max(2048),
    captchaAnswer: z.string().max(16),
  })
  .strict();

const otpVerifySchema = z
  .object({
    challengeId: z.string().uuid("Invalid verification challenge"),
    code: z.string().trim().max(12),
  })
  .strict();

const resendOtpSchema = z
  .object({
    challengeId: z.string().uuid("Invalid verification challenge"),
  })
  .strict();

const resetRequestSchema = z
  .object({
    email: z.string().trim().max(254),
  })
  .strict();

const resetConfirmSchema = z
  .object({
    token: z.string().max(256),
    password: z.string().max(128),
    confirmPassword: z.string().max(128),
  })
  .strict();

export function zodFields(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of err.issues) out[i.path.join(".") || "_"] ??= i.message;
  return out;
}

export function emailDomainAllowed(email: string): boolean {
  const domain = email.split("@")[1]?.toLowerCase();
  return !!domain && allowedEmailDomains().includes(domain);
}

async function enforceIpLimit(scope: string, ip: string | undefined, max: number, windowSeconds: number) {
  if (!ip || ip === "unknown") return;
  if (!(await rateLimit(`${scope}-ip:${ip}`, max, windowSeconds))) {
    await audit({ action: "RATE_LIMIT_EXCEEDED", outcome: "DENIED", metadata: { scope, ip } });
    throw tooMany();
  }
}

// ---------- OTP ----------
const RESEND_COOLDOWN_SECONDS = 60;
const RESEND_PER_HOUR = 5;

async function issueOtp(user: Pick<User, "id" | "email" | "name">, purpose: OtpPurpose) {
  const code = generateOtp();
  const expiresAt = new Date(Date.now() + env().OTP_TTL_SECONDS * 1000);
  // Supersede any outstanding challenge so old codes cannot be used.
  await prisma.otpChallenge.updateMany({
    where: { userId: user.id, purpose, consumedAt: null, cancelledAt: null },
    data: { cancelledAt: new Date() },
  });
  const ch = await prisma.otpChallenge.create({
    data: { userId: user.id, purpose, codeHash: hashOtp(code, user.id, purpose), expiresAt },
  });
  const what = purpose === "LOGIN" ? "sign-in" : "account verification";
  const mail = await sendMail({
    type: purpose === "LOGIN" ? "OTP_LOGIN" : "OTP_REGISTRATION",
    to: user.email,
    subject: `Your CampusShield ${what} code`,
    body:
      `Your CampusShield ${what} code is ${code}. It expires in ${Math.round(env().OTP_TTL_SECONDS / 60)} minutes. ` +
      `If you did not request it, ignore this email.` +
      antiPhishingNotice(),
    sensitive: true,
  });
  if (mail.status === "FAILED") {
    await prisma.otpChallenge.update({ where: { id: ch.id }, data: { cancelledAt: new Date() } });
    await audit({
      actorUserId: user.id,
      action: `OTP_${purpose}_DELIVERY_FAILED`,
      entityType: "User",
      entityId: user.id,
      outcome: "FAILURE",
    });
    throw new AppError(
      503,
      "EMAIL_DELIVERY_FAILED",
      "Could not send the verification code email. Please check email configuration and try again.",
    );
  }
  return ch;
}

export type OtpResult = { ok: true; userId: string } | { ok: false; reason: "invalid" | "expired" | "cancelled" };

/** Validates code, expiry, purpose and attempt state; consumption is atomic (no concurrent replay). */
export async function checkOtp(challengeId: string, purpose: OtpPurpose, code: string): Promise<OtpResult> {
  const ch = await prisma.otpChallenge.findUnique({ where: { id: challengeId } });
  if (!ch || ch.purpose !== purpose || ch.consumedAt || ch.cancelledAt) return { ok: false, reason: "cancelled" };
  if (ch.expiresAt <= new Date()) return { ok: false, reason: "expired" };
  const matches = /^\d{6}$/.test(code) && safeEqual(ch.codeHash, hashOtp(code, ch.userId, purpose));
  if (!matches) {
    const upd = await prisma.otpChallenge.update({ where: { id: ch.id }, data: { attemptCount: { increment: 1 } } });
    if (upd.attemptCount >= env().OTP_MAX_ATTEMPTS) {
      await prisma.otpChallenge.update({ where: { id: ch.id }, data: { cancelledAt: new Date() } });
      await audit({
        actorUserId: ch.userId,
        action: `OTP_${purpose}_CANCELLED`,
        entityType: "User",
        entityId: ch.userId,
        outcome: "FAILURE",
        metadata: { reason: "too_many_attempts" },
      });
      return { ok: false, reason: "cancelled" };
    }
    return { ok: false, reason: "invalid" };
  }
  const consumed = await prisma.otpChallenge.updateMany({
    where: { id: ch.id, consumedAt: null, cancelledAt: null, expiresAt: { gt: new Date() } },
    data: { consumedAt: new Date() },
  });
  if (consumed.count !== 1) return { ok: false, reason: "cancelled" };
  return { ok: true, userId: ch.userId };
}

function otpError(reason: "invalid" | "expired" | "cancelled"): AppError {
  if (reason === "invalid") return badRequest("That code is incorrect. Please try again.");
  if (reason === "expired") return badRequest("That code has expired. Request a new code.");
  return badRequest("This verification attempt is no longer valid. Please start again.");
}

// ---------- UC-01 Registration ----------
export async function registerStudent(raw: unknown, ip?: string): Promise<{ challengeId: string }> {
  await enforceIpLimit("register", ip, 20, 3600);
  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) throw badRequest("Please fix the highlighted fields", zodFields(parsed.error));
  const d = parsed.data;
  const fields: Record<string, string> = {};
  const email = normalizeEmail(d.email);
  if (!emailDomainAllowed(email))
    fields.email = `Use your university email (${allowedEmailDomains()
      .map((x) => "@" + x)
      .join(", ")})`;
  const pw = passwordProblems(d.password);
  if (pw.length) fields.password = pw.join(" ");
  if (d.password !== d.confirmPassword) fields.confirmPassword = "Passwords do not match";
  if (Object.keys(fields).length) throw badRequest("Please fix the highlighted fields", fields);

  if (!(await rateLimit(`register:${email}`, 5, 3600))) {
    await audit({ action: "RATE_LIMIT_EXCEEDED", outcome: "DENIED", metadata: { scope: "register" } });
    throw tooMany();
  }

  const rollNumber = d.rollNumber.toUpperCase();
  const existing = await prisma.user.findFirst({ where: { OR: [{ email }, { rollNumber }] } });
  if (existing) {
    // Re-registration of an unverified account: allow restarting verification with new credentials.
    if (existing.accountStatus === "PENDING_VERIFICATION" && existing.email === email && existing.role === "STUDENT") {
      await prisma.user
        .update({
          where: { id: existing.id },
          data: {
            name: d.name,
            hostel: d.hostel,
            department: d.department,
            passwordHash: await hashPassword(d.password),
            rollNumber,
          },
        })
        .catch(() => {
          throw conflict("That roll number is already registered");
        });
      const ch = await issueOtp(existing, "REGISTRATION");
      return { challengeId: ch.id };
    }
    throw conflict(
      existing.email === email
        ? "An account with this email already exists"
        : "An account with this roll number already exists",
    );
  }
  let user: User;
  try {
    user = await prisma.user.create({
      data: {
        name: d.name,
        email,
        rollNumber,
        hostel: d.hostel,
        department: d.department,
        passwordHash: await hashPassword(d.password),
        role: "STUDENT",
      },
    });
  } catch {
    throw conflict("An account with this email or roll number already exists");
  }
  await audit({ actorUserId: user.id, action: "USER_REGISTERED", entityType: "User", entityId: user.id });
  const ch = await issueOtp(user, "REGISTRATION");
  return { challengeId: ch.id };
}

export async function verifyRegistrationOtp(challengeIdRaw: unknown, codeRaw: unknown, ip?: string): Promise<void> {
  await enforceIpLimit("otp-verify", ip, 30, 900);
  const parsed = otpVerifySchema.safeParse({ challengeId: challengeIdRaw, code: codeRaw });
  if (!parsed.success) throw badRequest("Invalid verification request");
  const { challengeId, code } = parsed.data;
  const r = await checkOtp(challengeId, "REGISTRATION", code);
  if (!r.ok) {
    await audit({
      action: "REGISTRATION_OTP_FAILED",
      entityType: "OtpChallenge",
      entityId: challengeId,
      outcome: "FAILURE",
      metadata: { reason: r.reason },
    });
    throw otpError(r.reason);
  }
  await prisma.user.updateMany({
    where: { id: r.userId, accountStatus: "PENDING_VERIFICATION" },
    data: { accountStatus: "ACTIVE", emailVerifiedAt: new Date() },
  });
  await audit({ actorUserId: r.userId, action: "ACCOUNT_VERIFIED", entityType: "User", entityId: r.userId });
}

// ---------- UC-02 Login ----------
const GENERIC_LOGIN_ERROR = "Incorrect email or password.";
// Pre-computed hash used to equalize timing for unknown emails.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword("dummy-password-for-timing-1"));

export async function loginWithCaptcha(raw: unknown, ip?: string) {
  await enforceIpLimit("login", ip, 30, 900);
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) throw badRequest("Invalid sign-in request", zodFields(parsed.error));
  const input = parsed.data;
  const email = normalizeEmail(input.email);
  const password = input.password;
  if (!(await rateLimit(`login:${email || "_anon"}`, 20, 900))) {
    await audit({ action: "RATE_LIMIT_EXCEEDED", outcome: "DENIED", metadata: { scope: "login", ip } });
    throw tooMany();
  }

  if (!(await verifyCaptcha(input.captchaToken, input.captchaAnswer))) {
    await audit({ action: "LOGIN_CAPTCHA_FAILED", outcome: "FAILURE", metadata: { ip } });
    throw badRequest("Please solve the security check correctly.", {
      captcha: "Incorrect or expired security answer",
    });
  }

  if (!email) throw new AppError(401, "AUTH_FAILED", GENERIC_LOGIN_ERROR);

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    await verifyPassword(await getDummyHash(), password);
    await audit({ action: "LOGIN_FAILED", outcome: "FAILURE", metadata: { reason: "unknown_account" } });
    throw new AppError(401, "AUTH_FAILED", GENERIC_LOGIN_ERROR);
  }
  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    await audit({
      actorUserId: user.id,
      action: "LOGIN_BLOCKED_LOCKED",
      entityType: "User",
      entityId: user.id,
      outcome: "DENIED",
    });
    throw new AppError(
      423,
      "ACCOUNT_LOCKED",
      "This account is temporarily locked after too many failed attempts. Try again in a few minutes.",
    );
  }
  const okPw = await verifyPassword(user.passwordHash, password);
  if (!okPw) {
    const expiredLock = user.lockedUntil && user.lockedUntil <= now;
    const attempts = (expiredLock ? 0 : user.failedPasswordAttempts) + 1;
    const lock = attempts >= env().PASSWORD_MAX_ATTEMPTS;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedPasswordAttempts: lock ? 0 : attempts,
        lockedUntil: lock ? new Date(now.getTime() + env().PASSWORD_LOCK_MINUTES * 60_000) : null,
      },
    });
    await audit({
      actorUserId: user.id,
      action: lock ? "ACCOUNT_LOCKED" : "LOGIN_FAILED",
      entityType: "User",
      entityId: user.id,
      outcome: "FAILURE",
      metadata: { reason: "bad_password" },
    });
    if (lock) {
      await sendMail({
        type: "ACCOUNT_LOCKED",
        to: user.email,
        subject: "CampusShield security notice: temporary sign-in lock",
        body:
          `Your CampusShield account was temporarily locked for ${env().PASSWORD_LOCK_MINUTES} minutes after ` +
          `${env().PASSWORD_MAX_ATTEMPTS} unsuccessful sign-in attempts. If this was not you, reset your password once unlocked.` +
          antiPhishingNotice(),
      });
    }
    throw new AppError(401, "AUTH_FAILED", GENERIC_LOGIN_ERROR);
  }
  if (user.accountStatus !== "ACTIVE") {
    await audit({
      actorUserId: user.id,
      action: "LOGIN_DENIED_STATUS",
      entityType: "User",
      entityId: user.id,
      outcome: "DENIED",
      metadata: { status: user.accountStatus },
    });
    if (user.accountStatus === "PENDING_VERIFICATION")
      throw new AppError(
        403,
        "UNVERIFIED",
        "Your email address is not verified yet. Complete registration verification first.",
      );
    throw new AppError(403, "ACCOUNT_INACTIVE", "This account cannot sign in. Contact the university support office.");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedPasswordAttempts: 0, lockedUntil: null, lastLoginAt: now },
  });
  const session = await createSession(user.id);
  await audit({ actorUserId: user.id, action: "LOGIN_SUCCESS", entityType: "User", entityId: user.id });
  return { user, session };
}

export async function resendOtp(challengeIdRaw: unknown, ip?: string): Promise<{ challengeId: string }> {
  await enforceIpLimit("otp-resend", ip, 15, 3600);
  const parsed = resendOtpSchema.safeParse({ challengeId: challengeIdRaw });
  if (!parsed.success) throw badRequest("This verification attempt is no longer valid. Please start again.");
  const { challengeId } = parsed.data;
  const old = await prisma.otpChallenge.findUnique({ where: { id: challengeId }, include: { user: true } });
  // Cancelled-by-attempts (3 wrong) challenges cannot be resumed; the user must restart.
  if (!old || old.consumedAt || (old.cancelledAt && old.attemptCount >= env().OTP_MAX_ATTEMPTS)) {
    throw badRequest("This verification attempt is no longer valid. Please start again.");
  }
  if (Date.now() - old.createdAt.getTime() < RESEND_COOLDOWN_SECONDS * 1000) {
    throw tooMany(`Please wait ${RESEND_COOLDOWN_SECONDS} seconds before requesting another code.`);
  }
  if (!(await rateLimit(`otp-resend:${old.userId}`, RESEND_PER_HOUR, 3600))) throw tooMany();
  const fresh = await issueOtp(old.user, old.purpose);
  return { challengeId: fresh.id };
}

// ---------- UC-13 Password reset ----------
const RESET_TTL_MS = 30 * 60_000;

export async function issuePasswordSetupLink(user: Pick<User, "id" | "email">): Promise<void> {
  await prisma.passwordResetToken.updateMany({
    where: { userId: user.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  const token = randomToken(32);
  await prisma.passwordResetToken.create({
    data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
  });
  await sendMail({
    type: "PASSWORD_RESET",
    to: user.email,
    subject: "Reset your CampusShield password",
    body:
      `Use this link within 30 minutes to choose a new password: ${env().APP_URL}/reset-password?token=${token}\n` +
      `If you did not request this, ignore this email.` +
      antiPhishingNotice(),
    sensitive: true,
  });
}

export async function requestPasswordReset(emailRaw: unknown, ip?: string): Promise<void> {
  await enforceIpLimit("reset", ip, 15, 3600);
  const parsed = resetRequestSchema.safeParse({ email: emailRaw });
  if (!parsed.success) return;
  const email = normalizeEmail(parsed.data.email);
  if (!email || !email.includes("@")) return; // same generic outcome as success
  if (!(await rateLimit(`reset:${email}`, 3, 3600))) return;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.accountStatus !== "ACTIVE") {
    await audit({
      actorUserId: user?.id,
      action: "PASSWORD_RESET_REQUESTED",
      outcome: "DENIED",
      metadata: { reason: user ? "inactive_account" : "unknown_account" },
    });
    return;
  }
  await issuePasswordSetupLink(user);
  await audit({ actorUserId: user.id, action: "PASSWORD_RESET_REQUESTED", entityType: "User", entityId: user.id });
}

export async function resetPassword(
  tokenRaw: unknown,
  passwordRaw: unknown,
  confirmRaw: unknown,
  ip?: string,
): Promise<void> {
  await enforceIpLimit("reset-confirm", ip, 20, 3600);
  const parsed = resetConfirmSchema.safeParse({ token: tokenRaw, password: passwordRaw, confirmPassword: confirmRaw });
  if (!parsed.success) throw badRequest("Please fix the highlighted fields", zodFields(parsed.error));
  const { token, password, confirmPassword } = parsed.data;

  const fields: Record<string, string> = {};
  const pw = passwordProblems(password);
  if (pw.length) fields.password = pw.join(" ");
  if (password !== confirmPassword) fields.confirmPassword = "Passwords do not match";
  if (Object.keys(fields).length) throw badRequest("Please fix the highlighted fields", fields);
  const invalid = badRequest("This reset link is invalid or has expired. Request a new one.");
  if (!token) throw invalid;
  const rec = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!rec || rec.consumedAt || rec.expiresAt <= new Date() || rec.user.accountStatus !== "ACTIVE") throw invalid;
  const newHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const consumed = await tx.passwordResetToken.updateMany({
      where: { id: rec.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (consumed.count !== 1) throw invalid;
    await tx.user.update({
      where: { id: rec.userId },
      data: { passwordHash: newHash, failedPasswordAttempts: 0, lockedUntil: null },
    });
    await tx.session.updateMany({ where: { userId: rec.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit({
      tx,
      actorUserId: rec.userId,
      action: "PASSWORD_RESET_COMPLETED",
      entityType: "User",
      entityId: rec.userId,
    });
  });
  await sendMail({
    type: "PASSWORD_CHANGED",
    to: rec.user.email,
    subject: "Your CampusShield password was changed",
    body:
      "Your password was just changed and all sessions were signed out. If this was not you, contact support immediately." +
      antiPhishingNotice(),
  });
}

export { revokeAllSessions };
