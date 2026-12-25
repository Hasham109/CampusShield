# CampusShield Production Security Deployment Checklist

> Use this checklist when deploying or auditing the production environment (Vercel + Prisma Postgres + custom DNS/SMTP). Never commit production `.env` values or secrets to source control.

---

## 1. Required Production Environment Variables (Vercel Project Settings)

| Variable | Classification | Production Requirement |
|---|---|---|
| `NODE_ENV` | Config | Must be `production` (enables HSTS, HTTPS `Secure` cookies, production CSP directives, and disables `/dev/mail`). |
| `APP_URL` | Config | Canonical HTTPS origin, e.g. `https://campus-shield-sandy.vercel.app` (or custom domain). Used for CSRF allowlist, password-reset URLs, and anti-phishing footers. **Do not include trailing slash or HTTP.** |
| `DATABASE_URL` | **Secret** | Least-privilege PostgreSQL connection string (`sslmode=require`) via Prisma Postgres. Never expose in `NEXT_PUBLIC_*` variables. |
| `DIRECT_URL` | **Secret** | Direct PostgreSQL migration URL (kept `Secret` in Vercel; used during `prisma migrate deploy` builds). |
| `SESSION_SECRET` | **Secret** | Cryptographically random 32+ byte secret (`openssl rand -hex 32`). Rotate immediately if suspected exposed (invalidates active sessions, OTPs, and reset links). |
| `UNIVERSITY_EMAIL_DOMAINS` | Config | Comma-separated allowed domain allowlist (e.g., `gmail.com,student.uet.edu.pk,uet.edu.pk`). |
| `EMAIL_PROVIDER` | Config | Must be `smtp` in production (never `development`). |
| `EMAIL_FROM` | Config | Authenticated sender identity matching SMTP domain, e.g. `CampusShield <no-reply@yourdomain>`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` | Config | Authenticated transactional SMTP relay host, port (`587` STARTTLS or `465` SSL), and username. |
| `SMTP_PASSWORD` | **Secret** | Dedicated app password or transactional SMTP API key (`Secret` type in Vercel). |
| `SMTP_SECURE` | Config | `true` for port `465`, `false` for STARTTLS on port `587` (`TLSv1.2+` minimum enforced). |
| `SMTP_REPLY_TO` | Config | Optional support/reply-to address (recommended when `EMAIL_FROM` is `no-reply@...`). |
| `UPLOAD_MAX_BYTES` | Config | Default `5242880` (5 MB max). |
| `OTP_TTL_SECONDS`, `OTP_MAX_ATTEMPTS` | Config | Defaults `300` (5 min) and `3` attempts. |
| `PASSWORD_MAX_ATTEMPTS`, `PASSWORD_LOCK_MINUTES` | Config | Defaults `5` attempts and `15` min lock. |

> **Preview Deployments:** Keep separate database and secret credentials for Preview branches if enabled, or restrict Vercel Preview Deployments to team-authenticated access only so unauthenticated previews cannot touch production data.

---

## 2. Edge, DNS, HTTPS & Optional Cloudflare Controls

- [ ] **HTTPS Enforcement:** Verify HTTP redirects to HTTPS with `308`/`301` and `Strict-Transport-Security: max-age=31536000; includeSubDomains` header is present in production responses.
- [ ] **Cloudflare (if custom domain is proxied behind Cloudflare):**
  - Enable **SSL/TLS Full (Strict)** encryption mode and **Always Use HTTPS**.
  - Enable Managed **WAF** rules and rate-limiting rules on `/api/auth/*` and `/api/complaints` as an additional edge layer alongside app-level PostgreSQL rate limiting.
  - Ensure Cloudflare forwards accurate `CF-Connecting-IP` / `X-Real-IP` / `X-Forwarded-For` headers (Vercel platform overwrites `x-real-ip` and `x-forwarded-for` at edge ingress).
  - If institutional policy upgrades beyond built-in SVG CAPTCHA (`AUD-08`), configure **Cloudflare Turnstile** with server-side secret verification (`https://challenges.cloudflare.com/turnstile/v0/siteverify`) verifying `success`, `hostname`, and `action`.
- [ ] **Header Verification (`curl -I https://<APP_URL>/login` & `/reset-password`):**
  - Confirm `X-Content-Type-Options: nosniff`, `Content-Security-Policy` (without unexpected third-party script origins), `Strict-Transport-Security`, and `Referrer-Policy: no-referrer` on `/reset-password`.
  - Confirm `Cache-Control: private, no-store` on authenticated `/student`, `/warden`, `/admin`, and `/api/attachments/*` responses.

---

## 3. Email Domain & Anti-Phishing Authentication

- [ ] **SPF:** Authorize only the production SMTP relay / mail provider IP ranges in DNS TXT (`v=spf1 ... ~all` or `-all`).
- [ ] **DKIM:** Enable DKIM signing at the SMTP provider for the domain in `EMAIL_FROM`.
- [ ] **DMARC:** Publish a DNS DMARC record (`_dmarc.<domain>`), beginning with `p=none` monitoring (`rua=mailto:...`) and progressing to `p=quarantine` / `p=reject` once all legitimate mail passes alignment.
- [ ] **Dedicated Transactional Relay:** Prefer a dedicated transactional provider (Postmark, Resend, SES, Mailgun) with custom domain DKIM over personal Gmail SMTP for institutional `@student.*.edu.pk` inbox delivery reliability.

---

## 4. Database Access, Backups & Retention

- [ ] **Least Privilege:** Verify the runtime `DATABASE_URL` user only holds schema DML (`SELECT/INSERT/UPDATE/DELETE`) on application tables; restrict schema DDL changes to `DIRECT_URL` during migrations.
- [ ] **Network & TLS:** Ensure PostgreSQL connections use TLS (`sslmode=require`) and database ports are not left publicly open without SSL + strong credentials.
- [ ] **Backups & Restore Drill:** Confirm automated daily snapshots are active in Prisma Postgres, retain 7–30 days of point-in-time recovery, and periodically test restoring a snapshot into an isolated staging DB.
- [ ] **Retention Housekeeping:** Schedule or run periodic cleanup for expired `Session`, `OtpChallenge`, `PasswordResetToken`, and old `NotificationOutbox` rows (note: `RateLimit` rows are pruned opportunistically by `pruneRateLimits()`).
- [ ] **ComplaintOwner Separation:** Restrict direct SQL console access to `ComplaintOwner` to emergency break-glass operators only so staff cannot correlate anonymous complainants (`UC-05`).

---

## 5. Logging, Monitoring & Incident Response

- [ ] **Monitoring Alerts:** Monitor Vercel function logs and `/admin/audit` for spikes in `LOGIN_FAILED`, `LOGIN_LOCKED`, `RATE_LIMIT_EXCEEDED`, `CAPTCHA_RATE_LIMITED`, `CSRF_REJECTED`, and `RBAC_DENIED`.
- [ ] **No Secret Logging:** Confirm `SESSION_SECRET`, `DATABASE_URL`, `SMTP_PASSWORD`, plaintext passwords, OTPs, and reset tokens are never emitted in Vercel logs.
- [ ] **Emergency Session Revocation:** To invalidate all active user sessions during an incident, rotate `SESSION_SECRET` in Vercel Environment Variables and redeploy (`HMAC-SHA256` session lookup fails immediately for all prior tokens). To revoke a single user, use Admin User Management (`block` or `delete`).
- [ ] **Secret Rotation & Rollback:**
  1. Generate new `SESSION_SECRET` / `SMTP_PASSWORD` / DB password in provider consoles.
  2. Update Vercel Environment Variables (`Production`), trigger redeploy, verify `GET /api/health` returns `{"ok":true,...}` without leaking internals.
  3. If a deployment introduces a regression, use **Vercel Instant Rollback** to the last verified deployment while keeping rotated secrets active.
