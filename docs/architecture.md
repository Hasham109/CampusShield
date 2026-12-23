# Architecture

CampusShield is a **modular monolith**: one Next.js (App Router, TypeScript) application and one PostgreSQL database.

```mermaid
flowchart LR
  Browser -->|HTTPS, cookie session| Next[Next.js: pages + /api route handlers]
  Next --> Services[src/server services: auth, captcha, complaints, admin, workflow]
  Services --> DB[(PostgreSQL via Prisma - data + BYTEA attachments)]
  Services --> Mail[Mail adapter]
  Mail -->|development| DevInbox[storage/dev-mail + /dev/mail]
  Mail -->|production| SMTP[SMTP via nodemailer]
```

## Layers
- `src/app/api/**` – thin route handlers. They only parse input and call a service. `authed([...roles], fn)` (in `src/server/http.ts`) takes the user and role **from the server session**, rejects cross-origin writes and audits role denials.
- `src/server/*.ts` – business rules: `auth`, `captcha`, `complaints` (+ DTO selects = privacy boundary), `admin` (assignment, users, categories, reports, audit), `workflow` (pure transition rules), `attachments`, `pdf`.
- `src/lib/*` – env validation, DB client (standard Postgres + Accelerate support), crypto, password hashing, mail adapter, audit writer, rate limiter.
- Pages are server components that call the same services; mutations go through the API.

## Key data-flow: complaint lifecycle
```mermaid
sequenceDiagram
  participant S as Student
  participant A as Admin
  participant W as Warden
  participant N as Notification Service
  S->>N: (submit) confirmation email + admin alert
  Note over S: Complaint = PENDING, tracking ID issued
  A->>W: assign (history row, current assignee updated)
  W->>N: set In Progress / Resolved + remark
  N->>S: status email (identity-safe)
  S->>S: feedback 1-5 or reopen to PENDING
```

## Registration (OTP) & Login (Password + CAPTCHA)
```mermaid
sequenceDiagram
  participant U as User
  participant API as /api/auth
  participant DB
  participant N as Mail
  U->>API: POST register(...)
  API->>DB: create PENDING_VERIFICATION user + hashed OTP
  API->>N: send 6-digit registration OTP (5 min TTL)
  U->>API: POST verify-registration-otp(challengeId, code)
  API->>DB: atomic consume, activate account
  U->>API: GET captcha -> POST login(email, password, captchaToken, captchaAnswer)
  API->>DB: verify single-use CAPTCHA + Argon2id password + lockout
  API-->>U: Set-Cookie cs_session (HttpOnly, SameSite=Lax)
```

## Anonymous complaint privacy
The only link between a complaint and the student is the `ComplaintOwner` table. Staff-facing queries use explicit `select`s that never include it. For anonymous complaints the staff DTO's `requester` is always `null`, mail to staff contains only the tracking ID/category, audit entries for anonymous creation/reopen carry no actor, and original attachment file names are discarded. Tests assert that no identity string appears in any staff read, report, PDF, audit listing, or staff email.

## Concurrency
Status changes use optimistic concurrency (`version` + status check in `updateMany`); reassignment compares the expected current warden; OTP consumption, CAPTCHA nonce consumption, and reopen are atomic conditional DB operations so concurrent replays cannot both succeed.
