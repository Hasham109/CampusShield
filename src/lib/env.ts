import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  UNIVERSITY_EMAIL_DOMAINS: z.string().min(1),
  EMAIL_PROVIDER: z.enum(["development", "smtp"]).default("development"),
  EMAIL_FROM: z.string().default("CampusShield <no-reply@example.test>"),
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

/** Validated lazily so `next build` works without secrets; fails loudly at first real use. */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${msg}`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.EMAIL_PROVIDER === "development") {
    throw new Error("EMAIL_PROVIDER=development is not allowed in production");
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
