// Vitest sets NODE_ENV="test"; avoid assigning read-only process.env.NODE_ENV directly.
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-123456";
process.env.UNIVERSITY_EMAIL_DOMAINS = "uni.test";
process.env.EMAIL_PROVIDER = "development";
process.env.APP_URL = "http://localhost:3000";

import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { setMailTransportForTests } from "@/lib/mail";
import type { Role } from "@prisma/client";

export type Mail = { to: string; subject: string; body: string };
export const mails: Mail[] = [];
const defaultTransport = {
  async send(m: { to: string; subject: string; body: string }) {
    mails.push({ to: m.to, subject: m.subject, body: m.body });
  },
};
export function restoreTestMailTransport() {
  setMailTransportForTests(defaultTransport);
}
restoreTestMailTransport();

export const PASSWORD = "Correct-Horse-9";
let n = 0;
export const uniq = () => `${Date.now().toString(36)}${++n}`;

export async function makeUser(
  role: Role,
  extra: Partial<{ name: string; accountStatus: "ACTIVE" | "BLOCKED" | "PENDING_VERIFICATION" }> = {},
) {
  const id = uniq();
  return prisma.user.create({
    data: {
      name: extra.name ?? `Test ${role} ${id}`,
      email: `${role.toLowerCase()}${id}@uni.test`,
      rollNumber: role === "STUDENT" ? `R-${id}`.toUpperCase() : null,
      hostel: "Block Z",
      passwordHash: await hashPassword(PASSWORD),
      role,
      accountStatus: extra.accountStatus ?? "ACTIVE",
      emailVerifiedAt: new Date(),
    },
  });
}
export const actor = (u: { id: string; role: Role; name?: string }) => ({ id: u.id, role: u.role, name: u.name });

export async function makeCategory(name = `Cat ${uniq()}`) {
  return prisma.category.create({ data: { name } });
}

export function lastOtpFor(email: string): string {
  const m = [...mails].reverse().find((x) => x.to === email && /code is (\d{6})/.test(x.body));
  if (!m) throw new Error("no otp mail for " + email);
  return /code is (\d{6})/.exec(m.body)![1];
}
export function lastResetToken(email: string): string {
  const m = [...mails].reverse().find((x) => x.to === email && /token=/.test(x.body));
  if (!m) throw new Error("no reset mail");
  return /token=([\w-]+)/.exec(m.body)![1];
}
