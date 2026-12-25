import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  UNIVERSITY_EMAIL_DOMAINS: z.string().min(1),
  EMAIL_PROVIDER: z.enum(["development", "smtp"]).default("development"),
  EMAIL_FROM: z.string().default("CampusShield <no-reply@example.test>"),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_SECURE: z.enum(["true", "false"]).optional(),
  SMTP_REPLY_TO: z.string().email().optional().or(z.literal("")),
  UPLOAD_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(5 * 1024 * 1024),
  OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(3),
  PASSWORD_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  PASSWORD_LOCK_MINUTES: z.coerce.number().int().positive().default(15),
});

export type Env = z.infer<typeof schema>;
let cached: Env | null = null;

function resolveDatabaseUrl(): string | undefined {
  const url =
    process.env.DATABASE_URL ||
    process.env.PRISMA_DATABASE_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL;
  if (url && !process.env.DATABASE_URL) {
    process.env.DATABASE_URL = url;
  }
  return url;
}

function resolveAppUrl(): string | undefined {
  if (process.env.APP_URL) return process.env.APP_URL;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  return host ? `https://${host}` : undefined;
}

/** Validated lazily so `next build` works without secrets; fails loudly at first real use. */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse({
    ...process.env,
    DATABASE_URL: resolveDatabaseUrl(),
    APP_URL: resolveAppUrl(),
  });
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${msg}`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.EMAIL_PROVIDER === "development") {
    throw new Error(
      "EMAIL_PROVIDER=development is not allowed in production. Set EMAIL_PROVIDER=smtp and SMTP_* env vars.",
    );
  }
  if (
    parsed.data.EMAIL_PROVIDER === "smtp" &&
    (!parsed.data.SMTP_HOST || !parsed.data.SMTP_PORT || !parsed.data.SMTP_USER || !parsed.data.SMTP_PASSWORD)
  ) {
    throw new Error("EMAIL_PROVIDER=smtp requires SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASSWORD.");
  }
  cached = parsed.data;
  return cached;
}

export function allowedEmailDomains(): string[] {
  return env()
    .UNIVERSITY_EMAIL_DOMAINS.split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}
