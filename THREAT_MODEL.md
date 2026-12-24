# CampusShield Threat Model (STRIDE)

> **Scope:** Phase 0 threat model of the CampusShield modular monolith (`Next.js 15 + PostgreSQL/Prisma + Nodemailer`).  
> **Note:** Reflects the actual implemented architecture, including email OTP on registration (`UC-01`/`UC-03`) and password + single-use CAPTCHA on sign-in (`UC-02`).

---

## 1. Protected Assets

1. **Credentials & Cryptographic Secrets:** `User.passwordHash` (Argon2id), `SESSION_SECRET` (HMAC key for sessions, OTPs, reset tokens, CAPTCHA tokens), `DATABASE_URL`, `SMTP_PASSWORD`.
2. **Authentication Artifacts:** `Session.sessionTokenHash`, `OtpChallenge.codeHash`, `PasswordResetToken.tokenHash`, `RateLimit` CAPTCHA nonces.
3. **Anonymous Complainant Identity (`ComplaintOwner`):** Mapping between `Complaint.id` and `User.id` when `Complaint.isAnonymous === true`, plus EXIF metadata in uploaded photos.
4. **Complaint & Administrative Data:** `Complaint` titles/descriptions, `Attachment.data` (`BYTEA`), `ComplaintStatusHistory`, `ComplaintAssignment`, `Feedback`, `Category`.
5. **Security & Compliance Trail:** Append-only `AuditLog` and `NotificationOutbox`.

---

## 2. Trust Boundaries & Entry Points

- **TB-1: Untrusted Internet / Browser ↔ Vercel Edge & Next.js App (`src/app/**`, `src/middleware.ts`):** All public pages, forms, query params, cookies, `Origin`/`Host`/`X-Forwarded-Host` headers, multipart file uploads, and JSON bodies cross this boundary.
- **TB-2: Next.js API Route Handlers (`src/app/api/**`) ↔ Domain Services (`src/server/**`):** `authed(roles, fn)` and `publicRoute(fn)` enforce origin checks, session extraction, and role verification.
- **TB-3: Server Services ↔ PostgreSQL / Prisma Postgres (`src/lib/db.ts`):** Parameterized ORM queries over TLS (in production); **note:** DB operators with direct SQL privileges sit inside TB-3 and can query `ComplaintOwner`.
- **TB-4: Server Services ↔ External SMTP Provider (`src/lib/mail.ts`):** Outbound SMTP over TLS (`nodemailer`) delivering OTP codes, password reset links, and status alerts.

### Actors & Attackers
- **Unauthenticated Internet User / Bot:** Can access `/`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/api/health`, `/api/auth/*`.
- **Malicious Student (Authenticated):** Attempts IDOR on other students' complaints, role escalation to Warden/Admin, stored XSS in complaint fields, or malicious file upload.
- **Malicious / Curious Warden (Authenticated):** Attempts access to unassigned complaints, other Wardens' queues, Admin endpoints, or deanonymization of anonymous complaints.
- **Malicious / Compromised Admin (Authenticated):** Attempts self-deletion, audit log tampering, or deanonymization of anonymous complaints (application-level protection prevents the latter; DB-operator risk remains).
- **External Phishing / Spoofing Attacker:** Sends fake CampusShield password-reset or OTP-harvesting emails, or attempts open redirects / host-header poisoning.

---

## 3. STRIDE Analysis & Mitigations

| Category | Threat Scenario | Implemented Control | Residual Risk / Operational Action |
|---|---|---|---|
| **Spoofing** | Attacker spoofs `Origin` + `X-Forwarded-Host` to bypass CSRF check, or uses leaked `Host` in links. | `APP_URL` configured for reset links; `assertSameOrigin` checks `sec-fetch-site` and `Origin` against canonical `APP_URL`/`VERCEL_*` host allowlist (`AUD-01`); `NODE_ENV=production` emits HSTS (`AUD-03`). | Login uses password + CAPTCHA rather than WebAuthn/TOTP MFA (`AUD-08`); external SPF/DKIM/DMARC & Cloudflare WAF require DNS/edge setup (`SECURITY_DEPLOYMENT_CHECKLIST.md`). |
| **Spoofing / Phishing** | Phishing email mimics CampusShield OTP or reset notice; token leaks via `Referer`. | Single-use hashed reset tokens with 30-min TTL; `Referrer-Policy: no-referrer` on `/reset-password` (`AUD-03`); `assertSafeEmailHeader` CRLF check, HTML escaping, and official-domain anti-phishing warnings in emails & auth UI (`AUD-06`). | Users can still be phished off-origin if trained without MFA; custom verified SMTP domain with SPF/DKIM/DMARC (`p=quarantine`/`reject`) recommended. |
| **Tampering** | Mass assignment (sending extra `role`, `accountStatus`, `isActive` fields); SQLi; stored XSS. | Prisma parameterized queries; React escaping; `jsonBody()` `415`/`413` checks; `.strict()` Zod schemas across endpoints (with explicit `role: "STUDENT"` hardcoding on `/register`) (`AUD-07`); `object-src 'none'` CSP & `sandbox` CSP on attachments. | Next.js runtime still uses `'unsafe-inline'` in CSP (`AUD-03`); nonce-based CSP requires custom Next.js middleware integration later. |
| **Repudiation** | Staff or attackers deny failed logins, deletions, role denials, or status updates. | Append-only `AuditLog` without secrets (`CSRF_REJECTED`, `RATE_LIMIT_EXCEEDED`, `CAPTCHA_RATE_LIMITED`, login, admin, RBAC denials); `ComplaintStatusHistory` & `ComplaintAssignment` preserve history; `ACCOUNT_LOCKED` notice emailed (`AUD-11`). | Centralized external SIEM alerting and `NotificationOutbox` retention purging remain operational tasks (`AUD-09`). |
| **Information Disclosure** | Deanonymizing `isAnonymous` complaints via API, EXIF metadata, `/api/health`, or browser cache. | Isolated `ComplaintOwner`; explicit DTO selects; anonymous filenames stripped; `stripImageMetadata()` removes JPEG/PNG/WebP EXIF/XMP/COM (`AUD-05`); `/api/health` returns generic 500 (`AUD-04`); `Cache-Control: private, no-store` on `authed()` & protected routes (`AUD-03`). | Privileged DB operators with direct SQL access sit inside TB-3 and can query `ComplaintOwner`. |
| **Denial of Service** | Bot floods `/api/auth/captcha`, sprays passwords across emails, locks out known accounts, or bloats `RateLimit`. | Atomic single-statement PostgreSQL `rateLimit()` (`AUD-02`); per-IP + per-account throttling across auth endpoints and `30 / 5 min` IP limit on `/api/auth/captcha`; 15-min auto-expiring account lockout; `pruneRateLimits()` cleanup (`AUD-09`). | Built-in math CAPTCHA is weaker than external bot networks (Cloudflare Turnstile/WAF recommended at edge for large-scale abuse). |
| **Elevation of Privilege** | Student calls `/api/admin/**` or `/api/warden/**`, or passes `role: "ADMIN"` on `/register`. | `authed(roles, fn)` reads DB-backed session role; `/register` ignores extra keys & hardcodes `STUDENT`; `.strict()` Zod rejects extra fields on protected mutations; `deleteUser` blocks self-delete (`UC-11`). | Requires re-running RBAC/IDOR test suite whenever new routes are added. |

---

## 4. Security Assumptions & Accepted Boundaries

1. **Application-Level Anonymity (`UC-05`):** CampusShield prevents Admin and Warden roles from seeing anonymous complainant identity via UI, APIs, reports, PDFs, audit logs, and emails. It does **not** guarantee anonymity from a privileged database operator with direct SQL access to `ComplaintOwner`.
2. **Authentication Policy (`UC-02`):** Sign-in currently uses password + single-use CAPTCHA per product-owner UX policy rather than per-login OTP or hardware MFA (`AUD-08`).
3. **Platform Controls:** HTTPS enforcement, DDoS protection, and managed PostgreSQL encryption at rest depend on Vercel and Prisma Postgres / Cloudflare edge configuration (`SECURITY_DEPLOYMENT_CHECKLIST.md` in later phases).
