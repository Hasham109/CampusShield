import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { hashToken, randomToken } from "@/lib/crypto";
import type { Role, User } from "@prisma/client";

export const SESSION_COOKIE = "cs_session";
const ABSOLUTE_MS = 8 * 60 * 60 * 1000;
const IDLE_MS = 30 * 60 * 1000;

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + ABSOLUTE_MS);
  await prisma.session.create({ data: { userId, sessionTokenHash: hashToken(token), expiresAt } });
  return { token, expiresAt };
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export type SessionUser = Pick<User, "id" | "name" | "email" | "role" | "hostel" | "department" | "rollNumber">;

export async function userFromToken(token: string | undefined): Promise<(SessionUser & { sessionId: string }) | null> {
  if (!token) return null;
  const now = new Date();
  const s = await prisma.session.findUnique({ where: { sessionTokenHash: hashToken(token) }, include: { user: true } });
  if (!s || s.revokedAt || s.expiresAt <= now) return null;
  if (now.getTime() - s.lastSeenAt.getTime() > IDLE_MS) {
    await prisma.session.update({ where: { id: s.id }, data: { revokedAt: now } });
    return null;
  }
  if (s.user.accountStatus !== "ACTIVE") return null;
  if (now.getTime() - s.lastSeenAt.getTime() > 60_000) {
    await prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: now } });
  }
  const u = s.user;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    hostel: u.hostel,
    department: u.department,
    rollNumber: u.rollNumber,
    sessionId: s.id,
  };
}

export async function currentUser() {
  return userFromToken((await cookies()).get(SESSION_COOKIE)?.value);
}

export async function revokeSession(sessionId: string) {
  await prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function revokeAllSessions(userId: string) {
  await prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export const HOME_BY_ROLE: Record<Role, string> = { STUDENT: "/student", WARDEN: "/warden", ADMIN: "/admin" };
