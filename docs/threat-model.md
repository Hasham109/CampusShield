# Threat model (short)

**Assets:** account credentials, OTP/reset/CAPTCHA secrets, complaint content, anonymous complainant identity, audit trail.
**Trust boundaries:** browser ↔ server; server ↔ database; server ↔ mail provider.

| Threat | Mitigation | Test |
|---|---|---|
| Credential stuffing / brute force | Argon2id; single-use HMAC-signed math CAPTCHA on login; 5 failures → 15 min lock; generic errors; DB-backed rate limits | auth.test.ts |
| OTP guessing / replay (registration) | 6 digits, 5 min TTL, 3 attempts then cancel, HMAC-hashed, atomic single use, resend supersedes | auth.test.ts |
| CAPTCHA replay / tampering | HMAC-SHA256 signed payload bound to 5-min expiry + DB-recorded single-use nonce (`RateLimit` key) | auth.test.ts |
| Session theft / fixation | random 256-bit token stored only as HMAC; HttpOnly, SameSite=Lax, Secure in prod; idle 30 min / absolute 8 h; revoked on reset/block/delete | auth.test.ts |
| Role escalation | role from DB session only; registration schema ignores `role`; `authed([...roles])` default-deny; Admin only via CLI | auth/complaints tests |
| IDOR on complaints/attachments | every read/write scoped by owner or `currentWardenId`; 404 (not 403) for foreign IDs; denials audited | complaints.test.ts |
| CSRF | SameSite cookie + mandatory same-origin `Origin` check on all state-changing requests | http.ts |
| Unsafe uploads | magic-byte allowlist (JPEG/PNG/WebP), 5 MB cap, random keys, private PostgreSQL `BYTEA` storage, `nosniff`, authorized download only | unit + complaints tests |
| Anonymous identity leakage | isolated `ComplaintOwner`; explicit selects; no actor in anonymous audit rows; staff mail has no identity; filename discarded | complaints.test.ts |
| XSS | React output escaping, no raw HTML, CSP header | – |
| Account enumeration | identical responses for unknown email / reset / login | auth.test.ts |

**Out of scope / residual risk:** a database operator or someone with DB read access can join `ComplaintOwner`; image EXIF is not stripped; no malware scanning; in-process rate limiting depends on the DB, not a WAF; login uses password + CAPTCHA rather than per-login 2FA OTP per owner UX policy.
