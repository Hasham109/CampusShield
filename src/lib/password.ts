import { hash, verify } from "@node-rs/argon2";

// @node-rs/argon2 defaults to Argon2id. Work factors follow OWASP minimums (19 MiB, t=2, p=1).
const OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

const COMMON = new Set(
  [
    "password",
    "password1",
    "password123",
    "12345678",
    "123456789",
    "1234567890",
    "qwerty123",
    "qwertyuiop",
    "iloveyou",
    "admin123",
    "welcome1",
    "letmein123",
    "abc12345",
    "campusshield",
  ].map((s) => s.toLowerCase()),
);

/** Length-first policy: >= 10 chars, not a common password, at least one letter and one digit. */
export function passwordProblems(pw: string): string[] {
  const problems: string[] = [];
  if (pw.length < 10) problems.push("Use at least 10 characters.");
  if (pw.length > 128) problems.push("Use at most 128 characters.");
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) problems.push("Include at least one letter and one number.");
  if (COMMON.has(pw.toLowerCase())) problems.push("This password is too common.");
  return problems;
}
