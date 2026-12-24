# CampusShield Security Audit (Phase 0 Baseline → Phase 6 Verified)

> **Scope:** Security audit and verified Phase 1–6 hardening of CampusShield (`next@15.5.31`, `react@19.3.1`, `prisma@6.19.3` / PostgreSQL, `@node-rs/argon2@2.2.2`, `nodemailer`, `pdfkit`, `zod`).  
> **Important:** Verified hardening controls pass automated checks locally; no system should be claimed 100% secure, and external edge/staging penetration testing remains recommended (`SECURITY_TEST_PLAN.md`, `SECURITY_DEPLOYMENT_CHECKLIST.md`).

---

## 1. Detected Architecture, Stack & Entry Points

- **Application Model:** Modular monolith using Next.js 15 App Router (TypeScript) and PostgreSQL via Prisma ORM.
- **Deployment Target:** Vercel (`scripts/vercel-build.mjs`) with Prisma Postgres (`prisma+postgres://` Accelerate support via `@prisma/extension-accelerate` and direct `postgresql://`), plus local development via `embedded-postgres` (`scripts/dev-db.ts`) or `docker-compose.yml`.
- **Database Schema (`prisma/schema.prisma`):** `User`, `Category`, `Complaint`, `ComplaintOwner`, `ComplaintAssignment`, `ComplaintStatusHistory`, `Attachment` (stores `BYTEA` `data` and `storageKey`), `Feedback`, `OtpChallenge`, `Session`, `PasswordResetToken`, `AuditLog`, `NotificationOutbox`, `RateLimit`.
- **External Integrations:**
  - PostgreSQL / Prisma Postgres (`DATABASE_URL`, optional `DIRECT_URL` / `POSTGRES_URL`).
  - Transactional email via `nodemailer` (`EMAIL_PROVIDER=smtp`) or development file catcher (`storage/dev-mail`).
  - No external CAPTCHA widget, S3 bucket, Redis, or webhook endpoints currently exist.
- **Background Jobs:** None active in production; `retryFailedMail()` exists in `src/lib/mail.ts` as an unscheduled helper.

### Route Inventory

| Surface | Route(s) | Auth / Role |
|---|---|---|
| Public pages | `/`, `/login`, `/register`, `/forgot-password`, `/reset-password` | Public |
| Dev-only page | `/dev/mail` | Returns `404` when `NODE_ENV === "production"` or `EMAIL_PROVIDER !== "development"` |
| Public APIs | `GET /api/health`, `GET /api/auth/captcha`, `POST /api/auth/register`, `/verify-registration-otp`, `/resend-otp`, `/login`, `/forgot-password`, `/reset-password` | Public |
| Authenticated shared APIs | `POST /api/auth/logout`, `GET /api/attachments/[id]` | `STUDENT`, `WARDEN`, `ADMIN` (attachment also checks ownership/assignment) |
| Student pages & APIs | `/student`, `/student/new`, `/student/complaints`, `/student/complaints/[id]`; `POST /api/complaints`, `GET /api/student/complaints[/id]`, `POST .../feedback`, `POST .../reopen` | `STUDENT` (owner-scoped) |
| Warden pages & APIs | `/warden`, `/warden/complaints/[id]`; `GET /api/warden/complaints[/id]`, `PATCH .../status` | `WARDEN` (`currentWardenId`-scoped) |
| Admin pages & APIs | `/admin`, `/admin/unassigned`, `/admin/complaints[/id]`, `/admin/users`, `/admin/categories`, `/admin/reports`, `/admin/audit`; `GET/POST/PATCH/DELETE` under `/api/admin/**` | `ADMIN` |

---

## 2. Baseline Verification Results (Pre-Remediation)

Ran on `2026-12-25`:
- **Tracked secret check (`git ls-files`):** Only `.env.example` is tracked; `.env` is gitignored and not committed.
- **`npm run format:check`:** Passed (`prettier --check`).
- **`npm run lint`:** Passed (`eslint .`, 0 errors, 0 warnings).
- **`npm run typecheck`:** Passed (`tsc --noEmit`).
- **`npm test` (`vitest run` against `embedded-postgres`):** **42/42 tests passed** across 3 files (`tests/complaints.test.ts` [19], `tests/auth.test.ts` [16], `tests/unit.test.ts` [7]).
- **`npm audit`:** **6 vulnerabilities (1 moderate, 5 high)** in transitive dependencies:
  - `postcss <=8.5.22` (High — via `next@15.5.31`; automated fix suggests breaking upgrade to `next@16.5.3`).
  - `deepmerge-ts <8.0.0` (High) and `effect <=3.22.0` (High/Moderate) via `@prisma/config` / `prisma@6.19.3` CLI dev dependency (automated fix suggests breaking upgrade to `prisma@8.0.1`).

---

## 3. Existing Security Controls Verified

- **Password Hashing (`src/lib/password.ts`):** Argon2id (`memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`), minimum 10 chars, letter + digit requirement, small common-password blocklist.
- **Registration OTP (`src/server/auth.ts`, `src/lib/crypto.ts`):** 6-digit `crypto.randomInt` OTP, 5-minute TTL, HMAC-SHA256 bound to `userId:purpose:code`, atomic `updateMany` single-use consumption, 3-attempt cancellation, 60s resend cooldown, and `503` fail-closed behavior if email delivery fails.
- **Session Management (`src/server/session.ts`):** 256-bit random token stored only as HMAC-SHA256 hash; `HttpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`; 30-min idle and 8-hour absolute expiry; server-side revocation on logout, password reset, user block/deactivate, and user deletion.
- **RBAC & IDOR Defense (`src/server/http.ts`, `src/server/guard.ts`, `src/server/complaints.ts`):** Default-deny `authed(roles, fn)` wrapper reading role from server DB session; `404` returned on foreign/unassigned complaint or attachment IDs; denials logged to `AuditLog`.
- **Anonymous Complaint Isolation (`prisma/schema.prisma`, `src/server/complaints.ts`):** Ownership isolated in `ComplaintOwner`; explicit Prisma `select`s omit owner from staff DTOs, PDFs, reports, audit logs, and staff emails; original filenames stripped on anonymous uploads.
- **SQL Injection Defense:** Parameterized Prisma ORM queries throughout; `/api/health` uses tagged template `prisma.$queryRaw\`SELECT 1\``.
- **Upload Validation (`src/server/attachments.ts`):** Magic-byte inspection (JPEG/PNG/WebP), 5 MB limit, sanitized display name, private PostgreSQL `BYTEA` storage, `X-Content-Type-Options: nosniff`.

---

## 4. Vulnerabilities & Missing Controls Identified

| ID | Finding | Location | Severity | Remediation Status | Impact & Evidence |
|---|---|---|---|---|---|
| **AUD-01** | **Spoofable Host header in CSRF origin check & no canonical `APP_URL` verification** | `src/server/http.ts` (`assertSameOrigin`) | **High** | **Fixed (Phase 1)** | Now validates `sec-fetch-site` and checks `Origin` against canonical `APP_URL` / configured `VERCEL_*` hosts (with HTTPS enforced in production), auditing `CSRF_REJECTED` attempts. Covered in `tests/security.test.ts`. |
| **AUD-02** | **Non-atomic `rateLimit()`, missing per-IP throttling, and unprotected `/api/auth/captcha`** | `src/lib/ratelimit.ts`, `src/server/auth.ts`, `src/app/api/auth/captcha/route.ts` | **High** | **Fixed (Phase 1–2)** | Replaced read-modify-write with atomic PostgreSQL `INSERT ... ON CONFLICT DO UPDATE ... RETURNING count`; added `clientIp` per-IP + per-account limits across all auth endpoints and `30 / 5 min` IP throttling on `/api/auth/captcha`. Covered in `tests/security.test.ts`. |
| **AUD-03** | **Missing HSTS, `Cache-Control: no-store` on authenticated responses, permissive CSP `'unsafe-inline'`, and `Referrer-Policy` on token URLs** | `next.config.mjs`, `src/middleware.ts`, `src/server/http.ts` | **High** | **Fixed (Phase 3–4)** *(CSP `'unsafe-inline'` partially retained for Next.js inline runtime)* | Added production HSTS (`max-age=31536000; includeSubDomains`), `Cache-Control: private, no-store` on `authed()` responses and protected middleware routes, `object-src 'none'`, and `Referrer-Policy: no-referrer` on `/reset-password` & attachments. Nonce-based strict CSP remains a future enhancement. |
| **AUD-04** | **Unauthenticated `/api/health` leaks internal error strings** | `src/app/api/health/route.ts` | **Medium** | **Fixed (Phase 3)** | Returns generic `"Service unavailable"` on 500 (logging full error server-side only) and sets `Cache-Control: no-store`. Covered in `tests/security.test.ts`. |
| **AUD-05** | **Image EXIF/GPS metadata preserved on uploads & `inline` attachment disposition without sandbox CSP** | `src/server/attachments.ts`, `src/app/api/attachments/[id]/route.ts` | **Medium** | **Fixed (Phase 3)** | Pure-Node `stripImageMetadata()` removes JPEG `APP1`–`APP15`/`COM`, PNG `eXIf`/`tEXt`/`zTXt`/`iTXt`/`tIME`, and WebP `EXIF`/`XMP ` chunks. `/api/attachments/[id]` adds `Content-Security-Policy: sandbox; default-src 'none'; img-src 'self'` and `Referrer-Policy: no-referrer`. Covered in `tests/security.test.ts`. |
| **AUD-06** | **Email header CRLF not rejected, no HTML-safe escaping/anti-phishing guidance, and `createWarden` reset silently throttled** | `src/lib/mail.ts`, `src/server/auth.ts`, `src/server/admin.ts`, auth pages | **Medium** | **Fixed (Phase 2)** | Added `assertSafeEmailHeader()`, `escapeHtml()`, `antiPhishingNotice()` in emails and auth pages, plus dedicated `issuePasswordSetupLink()` for Warden onboarding. Covered in `tests/security.test.ts`. |
| **AUD-07** | **Mass-assignment / strict schema & Content-Type enforcement gaps on API handlers** | `src/server/http.ts`, `src/server/*`, `src/app/api/**` | **Medium** | **Fixed (Phase 2–3)** | `jsonBody()` requires `application/json` (`415`) and <= 64 KB (`413`). Added `.strict()` Zod schemas across auth/complaint/warden/admin handlers (`registerSchema` intentionally strips extra keys per existing `tests/auth.test.ts` contract). Covered in `tests/security.test.ts`. |
| **AUD-08** | **Built-in arithmetic CAPTCHA & absence of phishing-resistant MFA on sign-in** | `src/server/captcha.ts`, `src/server/auth.ts` | **Medium** | **Accepted / Documented Trade-Off** | Preserved by explicit product-owner UX requirement (OTP on registration; math CAPTCHA on login). External Cloudflare Turnstile or WebAuthn/TOTP MFA documented in `SECURITY_DEPLOYMENT_CHECKLIST.md` as optional upgrade paths. |
| **AUD-09** | **Unbounded growth of `RateLimit` (`captcha:*`) & `NotificationOutbox` PII retention** | `src/lib/ratelimit.ts`, `src/lib/mail.ts` | **Low** | **Partially Fixed (Phase 1)** | Added `pruneRateLimits()` opportunistic cleanup for expired `captcha:*` and stale `RateLimit` windows; `NotificationOutbox` retention purging remains operational/scheduled (`SECURITY_DEPLOYMENT_CHECKLIST.md`). |
| **AUD-10** | **Transitive dependency advisories in `next` (`postcss`) and `prisma` (`deepmerge-ts`, `effect`)** | `package.json`, `package-lock.json` | **Low** *(build/CLI usage)* | **Tracked Upstream (Phase 5)** | Verified post-hardening `npm audit`: 6 advisories (1 moderate, 5 high; 0 critical) requiring breaking major bumps (`next@16.5.3`, `prisma@8.0.1`). CI enforces `npm audit --audit-level=critical` until planned major upgrades. |
| **AUD-11** | **Account lockout alerts & progressive delay** | `src/server/auth.ts` | **Low** | **Fixed (Phase 2)** | Sends `ACCOUNT_LOCKED` security alert email on 5-failure lockout alongside per-IP rate limits without disclosing account existence to the caller. Covered in `tests/security.test.ts`. |
| **AUD-12** | **Session rotation / fixation & reauthentication checks** | `src/server/session.ts`, `src/server/auth.ts` | **Informational** | **Verified** | Fresh 256-bit random session issued on sign-in; all sessions invalidated on logout, password reset, block, and user deletion. |
