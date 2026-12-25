# CampusShield Security Changelog

> **Scope:** Security hardening implemented across Phases 1–6 while preserving CampusShield's roles (`STUDENT`, `WARDEN`, `ADMIN`), complaint statuses (`PENDING`, `IN_PROGRESS`, `RESOLVED`), isolated `ComplaintOwner` anonymity, registration OTP (`UC-01`/`UC-03`), CAPTCHA-protected sign-in (`UC-02`), password reset (`UC-13`), and Admin user deletion with history preservation (`UC-11`).
> **Note:** No database schema migration or destructive user data change was required.

---

## Summary of Implemented Security Changes

### Phase 1 — Origin/CSRF Boundary & Atomic Rate Limiting (`AUD-01`, `AUD-02`, `AUD-09`)
- **Canonical Origin & Proxy Header Validation (`src/server/http.ts`):**
  - Updated `assertSameOrigin(req)` to check `sec-fetch-site` (rejecting `"cross-site"`) and validate `Origin` (requiring `https:` in production) against an explicit `allowedOriginHosts()` allowlist derived from `APP_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, and `VERCEL_URL` (plus `localhost:3000` / `127.0.0.1:3000` in non-production), rather than trusting spoofable `x-forwarded-host` headers.
  - Added `clientIp(req)` for per-IP rate limiting and `withPrivateNoStore()` (`Cache-Control: private, no-store`) to `authed()` API responses.
  - Added `CSRF_REJECTED` audit logging on cross-site/origin rejections.
- **Atomic PostgreSQL Rate Limiting & Cleanup (`src/lib/ratelimit.ts`):**
  - Replaced the previous `findUnique` + `upsert`/`update` pattern with a single-statement atomic PostgreSQL `INSERT ... ON CONFLICT ("key") DO UPDATE ... RETURNING "count"` via `prisma.$queryRaw`, eliminating TOCTOU race conditions under concurrent requests.
  - Added `pruneRateLimits()` (opportunistic 2% cleanup of expired `captcha:*` nonces older than 1 hour and general rate-limit windows older than 24 hours).
- **CAPTCHA Endpoint Throttling (`src/app/api/auth/captcha/route.ts`):**
  - Added per-IP rate limiting (30 requests / 5 minutes) returning HTTP `429` when exceeded and emitting a `CAPTCHA_RATE_LIMITED` audit event.

### Phase 2 — Authentication Hardening, Email Safety & Anti-Phishing (`AUD-06`, `AUD-11`, `AUD-12`)
- **Per-IP + Per-Account Auth Limits & Strict Schemas (`src/server/auth.ts` & `src/app/api/auth/*/route.ts`):**
  - Added `enforceIpLimit` alongside per-account rate limits across login, registration, OTP verification, OTP resend, forgot-password, and password reset endpoints, wiring `clientIp(req)` from each route handler (`login`, `register`, `verify-registration-otp`, `resend-otp`, `forgot-password`, `reset-password`).
  - Converted/introduced `.strict()` Zod schemas (`loginSchema`, `otpVerifySchema`, `resendOtpSchema`, `resetRequestSchema`, `resetConfirmSchema`) to reject unexpected properties.
  - Logged `RATE_LIMIT_EXCEEDED` audit events and triggered an `ACCOUNT_LOCKED` security notification email when 5 consecutive failed password attempts trigger a temporary 15-minute lockout (`PASSWORD_MAX_ATTEMPTS` / `PASSWORD_LOCK_MINUTES`).
  - Exported `issuePasswordSetupLink(user)` so `createWarden` (`src/server/admin.ts`) reliably sends initial Warden onboarding setup links without being dropped by public `forgot-password` throttles.
- **Email CRLF Injection Guard, Multipart HTML & Anti-Phishing Copy (`src/lib/mail.ts`, `src/lib/env.ts`, `src/app/(public)/{login,register,forgot-password,reset-password}/page.tsx`):**
  - Added `assertSafeEmailHeader()` rejecting `\r`, `\n`, and `\0` in recipient addresses, sender, `SMTP_REPLY_TO`, and subjects.
  - Added `escapeHtml()`, `antiPhishingNotice()`, and `renderHtmlEmail()` to deliver clean XSS-escaped multipart (`text` + `html`) emails (highlighted OTP box, reset CTA button, official portal footer) with `TLSv1.2+` minimum, SMTP timeouts, `Auto-Submitted: auto-generated`, and `X-Entity-Ref-ID` per-message headers.
  - Updated public auth pages (`/login`, `/register`, `/forgot-password`, `/reset-password`) with anti-phishing reminders and aligned `/forgot-password` messaging with CAPTCHA sign-in.

### Phase 3 — API Input Guardrails, Error Safety & Upload Privacy (`AUD-04`, `AUD-05`, `AUD-07`)
- **JSON Request Guardrails & Strict Mass-Assignment Rejection (`src/server/http.ts`, `src/server/complaints.ts`, `src/server/admin.ts`, and API routes):**
  - Updated `jsonBody()` to require `Content-Type: application/json` (`415`), enforce a 64 KB default body cap (`413`), and reject JSON arrays or non-object payloads.
  - Added `.strict()` Zod validation to `complaintSchema`, `wardenSchema`, `updateUserDetails`, `categorySchema`, `updateCategory`, and route handlers under `src/app/api/admin/users/[id]/route.ts`, `src/app/api/admin/complaints/[id]/{assign,reassign}/route.ts`, `src/app/api/{warden,admin}/complaints/[id]/status/route.ts`, and `src/app/api/student/complaints/[id]/{feedback,reopen}/route.ts`.
  - Intentionally kept `registerSchema` non-`.strict()` (stripping extra keys rather than failing) while ignoring client-supplied `role` fields and hardcoding `STUDENT` registration, preserving existing registration behavior verified in `tests/auth.test.ts`.
- **Safe Health Endpoint (`src/app/api/health/route.ts`):**
  - Removed raw `e.message` disclosure on HTTP 500 failure (returning generic `"Service unavailable"` and logging server-side) and added `Cache-Control: no-store`.
- **Pure-Node Image Metadata Stripping & Sandboxed Attachment Serving (`src/server/attachments.ts`, `src/app/api/attachments/[id]/route.ts`):**
  - Added `stripImageMetadata()` inside `validateUpload()` to remove JPEG `APP1`–`APP15`/`COM`, PNG `eXIf`/`tEXt`/`zTXt`/`iTXt`/`tIME`, and WebP `EXIF`/`XMP ` metadata chunks (and clear `VP8X` EXIF/XMP flags) so anonymous complainant photos do not leak EXIF GPS/device metadata.
  - Added `Content-Security-Policy: sandbox; default-src 'none'; img-src 'self'` and `Referrer-Policy: no-referrer` on `/api/attachments/[id]` responses.

### Phase 4 — Browser Headers & Cache Control (`AUD-03`)
- **HTTP Headers (`next.config.mjs`, `src/middleware.ts`):**
  - Added `Strict-Transport-Security: max-age=31536000; includeSubDomains` in production builds.
  - Tightened CSP (`object-src 'none'` and `upgrade-insecure-requests` in production).
  - Configured `Referrer-Policy: no-referrer` and `Cache-Control: private, no-store` on `/reset-password`.
  - Added `Cache-Control: private, no-store` in `src/middleware.ts` on matched protected application routes.

### Phase 5 — Dependency Auditing & CI Checks (`AUD-10`)
- **CI Pipeline (`.github/workflows/ci.yml`):**
  - Added committed-secret guard (`git ls-files .env` check) and dependency vulnerability gate (`npm audit --audit-level=critical`).
  - Documented the 6 remaining transitive high/moderate advisories (`postcss` via `next@15.5.31`, and `deepmerge-ts`/`effect` via `prisma@6.19.3` CLI) rather than forcing breaking major upgrades (`next@16.5.3` / `prisma@8.0.1`) without dedicated migration testing.

---

## Modified & Added Files

| Area | Files |
|---|---|
| Core Libraries | `src/lib/ratelimit.ts`, `src/lib/mail.ts` |
| Server Services | `src/server/http.ts`, `src/server/auth.ts`, `src/server/attachments.ts`, `src/server/complaints.ts`, `src/server/admin.ts` |
| API Route Handlers | `src/app/api/health/route.ts`, `src/app/api/auth/{captcha,login,register,verify-registration-otp,resend-otp,forgot-password,reset-password}/route.ts`, `src/app/api/attachments/[id]/route.ts`, `src/app/api/admin/users/[id]/route.ts`, `src/app/api/admin/complaints/[id]/{assign,reassign}/route.ts`, `src/app/api/{warden,admin}/complaints/[id]/status/route.ts`, `src/app/api/student/complaints/[id]/{feedback,reopen}/route.ts` |
| Pages, Middleware & Config | `src/app/(public)/{login,register,forgot-password,reset-password}/page.tsx`, `src/middleware.ts`, `next.config.mjs`, `.github/workflows/ci.yml` |
| Tests & Docs | `tests/security.test.ts`, `tests/complaints.test.ts` (valid minimal PNG test fixture), `SECURITY_AUDIT.md`, `THREAT_MODEL.md`, `SECURITY_IMPLEMENTATION_PLAN.md`, `SECURITY_CHANGELOG.md`, `SECURITY_TEST_PLAN.md`, `SECURITY_DEPLOYMENT_CHECKLIST.md` |
