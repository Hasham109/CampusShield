# CampusShield Security Test Plan & Verification Results

> **Execution Date:** `2026-12-25`  
> **Test Environment:** Local Node/Vitest against ephemeral PostgreSQL (`embedded-postgres` on port `54329` via `tests/global-setup.ts`, applying `npx prisma migrate deploy`), plus ESLint, Prettier, TypeScript (`tsc --noEmit`), Next.js production build, and `npm audit`.  
> **Important:** Production (`https://campus-shield-sandy.vercel.app`) was **not** actively attacked or scanned destructively.

---

## 1. Automated Verification Summary

| Check | Command | Outcome | Notes |
|---|---|---|---|
| Formatting | `npm run format:check` | **Passed** (exit `0`) | All `src/**/*.{ts,tsx,css}`, `scripts/*.ts`, `tests/*.ts` formatted with Prettier. |
| Static Lint | `npm run lint` | **Passed** (exit `0`) | `eslint .` passed with zero errors. |
| Production Build | `npm run build` | **Passed** (exit `0`) | `prisma generate && next build` succeeded across all 19 static/route entries. |
| Type Checking | `npm run typecheck` | **Passed** (exit `0`) | `tsc --noEmit` succeeded after production build. |
| Security & Functional Tests | `npm test` | **Passed (53 / 53 tests)** | 4 test files (`auth.test.ts`: 16, `complaints.test.ts`: 19, `security.test.ts`: 11, `unit.test.ts`: 7); 0 skipped, 0 failed. |
| Dependency Audit | `npm audit` | **6 advisories (1 moderate, 5 high)** | All 6 in transitive dev/build packages (`postcss <=8.5.22` via `next@15.5.31`; `deepmerge-ts`/`effect` via `prisma@6.19.3`); 0 Critical. CI gates on `--audit-level=critical`. |

---

## 2. Security Test Matrix & Regression Coverage

### A. Authentication, OTP & Recovery (`tests/auth.test.ts` — 16/16 Passed)
- `UC-01 / UC-03 registration OTP`:
  - Domain allowlist enforcement (`rejects a non-university email domain`).
  - Password complexity & confirmation (`rejects weak passwords and mismatched confirmation`).
  - Pending activation & client role stripping (`creates a pending student, activates only after OTP, and ignores a client-supplied role`).
  - Uniqueness & account enum checks (`rejects duplicate email and roll number`).
  - Keyed OTP hashing, non-exposure in `NotificationOutbox`, single-use guarantee (`stores registration OTPs hashed, never persists them in the outbox, and enforces single use`).
  - Attempt limits, TTL expiration, supersede-on-resend (`cancels registration OTP after 3 wrong attempts, enforces expiry, and supersedes on resend`).
  - Fail-closed OTP mail error handling (`fails loudly and cancels the challenge when registration OTP email delivery fails`).
- `UC-02 login with password + CAPTCHA`:
  - Single-use CAPTCHA enforcement & `HttpOnly` session creation (`requires a valid single-use CAPTCHA and creates an HttpOnly-backed session on success`).
  - Tampered/expired CAPTCHA rejection (`rejects tampered or expired CAPTCHA tokens`).
  - 5-attempt temporary 15-min lockout & anti-enumeration error parity (`locks the account for 15 minutes after 5 wrong passwords and uses a generic error`, `gives the same error for an unknown email and denies blocked users`).
  - Session revocation upon block (`blocked users lose existing sessions`).
  - Audit completeness without plaintext secrets (`audits successful and failed logins without secrets`).
- `UC-13 password reset`:
  - Account-enumeration safety (`is generic for unknown emails and sends nothing`).
  - Single-use reset, session invalidation, no auto-login (`resets once, revokes sessions, never creates a session, and allows CAPTCHA login afterwards`).
  - Expiry & blocked-user enforcement (`rejects expired tokens and blocked accounts`).

### B. Authorization, RBAC, IDOR, Anonymity & Audit (`tests/complaints.test.ts` — 19/19 Passed)
- `UC-04 submit complaint`: Tracking ID uniqueness, student-only creation, magic-byte PNG upload & disallowed/oversized file rejection (`rejects disallowed and oversized attachments, accepts a real PNG`). Note: synthetic upload fixture uses a valid minimal `IHDR`+`IEND` PNG matching strict EXIF-cleaning validation.
- `UC-06 ownership (IDOR)`: `students see only their own complaints`.
- `UC-05 anonymity`: `never exposes the student identity through any staff-facing read, report, mail or audit entry`; `shows identity for normal complaints to staff (only what is needed)`.
- `UC-08/09 warden scope and status updates`: `wardens see/update only their assigned complaints; denials are audited`; transition invariants & admin override.
- `UC-10 assignment`: Staff assignment/reassignment history preservation.
- `UC-07 feedback and reopen`: Single-rating per resolved status & ownership enforcement on reopen (`only the owner can reopen`).
- `UC-11 users and categories`: Self-block denial & session revocation on block; foreign-key-protected category deletion; Admin deletion of active/disabled users excluding self while freeing email/roll for re-registration and preserving historical complaints (`lets Admin delete any user (including disabled) except self, freeing email/roll for re-registration and preserving complaint history`).
- `UC-12 reports and audit`: PDF report generation and secret-free `AuditLog`.

### C. Security Hardening Regression Suite (`tests/security.test.ts` — 11/11 Passed)
1. **CSRF / Origin Spoofing:** `rejects spoofed x-forwarded-host + foreign origin and cross-site Sec-Fetch-Site` (`POST` with forged `x-forwarded-host` and foreign `Origin`, plus `Sec-Fetch-Site: cross-site`).
2. **Atomic Concurrency Rate Limit:** `enforces atomic rate limiting under concurrent requests` (10 simultaneous calls with limit 4 → exactly 4 allowed, 6 rejected).
3. **CAPTCHA Rate Limit:** `rate-limits /api/auth/captcha per IP` (30 allowed per IP, 31st returns `429`).
4. **Email CRLF Injection:** `blocks CRLF header injection in email recipients and subjects` (verifies `assertSafeEmailHeader` and `sendMail` throw on `\r`/`\n`).
5. **Anti-Phishing & Lockout Notice:** `includes official portal URL & anti-phishing notice and notifies on lockout`.
6. **Admin Warden Onboarding Reliability:** `createWarden delivers setup email even if forgot-password limit was reached`.
7. **Content-Type & Body Cap:** `rejects non-JSON Content-Type (415) and oversized JSON bodies (413)`.
8. **Strict Zod Mass Assignment:** `rejects unexpected mass-assignment properties via strict Zod schemas` (tests `createCategory`, `loginWithCaptcha`, and `PATCH /api/admin/users/[id]` with unexpected `role`/`extraFlag`).
9. **EXIF/Metadata Stripping:** `strips EXIF/GPS/XMP/comment metadata from JPEG, PNG, and WebP images` (verifies GPS/camera/author marker payloads are stripped while preserving valid MIME signatures).
10. **Injection String Safety, Cache-Control & Sandboxed Attachments:** `sets Cache-Control: private, no-store on authenticated responses and sandbox CSP on attachments` (tests SQLi/XSS string payloads in complaint creation + verifies `Cache-Control: private, no-store`, `Content-Security-Policy: sandbox...`, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff`).
11. **Health Endpoint Redaction:** `health endpoint responds safely without leaking internal exceptions`.

### D. Unit Controls (`tests/unit.test.ts` — 7/7 Passed)
- Workflow transition matrix, feedback validation, Argon2id/password policy, upload magic-byte detection & filename sanitization, cryptographic generators, and page-size caps.

---

## 3. Not Run / Out of Scope in Local Environment

- **External Dynamic Scanners (OWASP ZAP, live WAF/DDoS/TLS verification):** Not executed against the hosted Vercel URL per non-destructive rules. Recommend running an authorized OWASP ZAP baseline scan and `curl -I` header verification against a dedicated staging deployment before production sign-off.
- **Standalone Static Security Scanners (Semgrep, Gitleaks, Trivy):** Not installed in local Windows workspace; ESLint, TypeScript, Prettier, `npm audit`, and `git ls-files .env` check ran locally instead.
- **Multi-term / Unaudited Business Policies:** Built-in arithmetic SVG CAPTCHA (`AUD-08`) and non-`.strict()` `registerSchema` extra-key stripping (to preserve existing `ADMIN`-strip behavior verified in `tests/auth.test.ts`) remain documented architectural choices.
