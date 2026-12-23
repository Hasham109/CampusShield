# CampusShield

University and hostel complaint-management portal built as a Next.js + PostgreSQL modular monolith.

> **Requirement boundary:** UC-01 through UC-12 are source requirements from *CampusShield – Use Cases and Use Case Diagram*. UC-13 through UC-25 are proposed extensions. Currently **Release 1 (UC-01–UC-13)** is implemented and verified; Release 2 (UC-14–UC-19, UC-24) and Release 3 (UC-20–UC-23, UC-25) are planned in [docs/requirements-traceability.md](docs/requirements-traceability.md).

## Features (Release 1)

- **Students:** Register with university email domain and roll-number uniqueness checks + email OTP activation (UC-01), submit normal or anonymous complaints with optional JPEG/PNG/WebP image upload and non-sequential tracking ID (UC-04, UC-05), track status history (UC-06), submit 1–5 feedback or reopen resolved complaints (UC-07).
- **Wardens:** View and filter only complaints currently assigned to them, inspect authorized attachments and history, and update status (`In Progress` / `Resolved`) with required remarks (UC-08, UC-09).
- **Admins:** Assign and reassign complaints with preserved assignment history (UC-10), manage Warden accounts, block/unblock/deactivate or delete any non-self user account (including disabled accounts, allowing re-registration while preserving complaint/audit history), manage complaint categories with open-complaint deletion protection (UC-11), view reports with PDF export and append-only audit logs (UC-12).
- **Security across all roles:** Registration requires university email domain + roll-number uniqueness + 6-digit email OTP verification (UC-01, UC-03). Sign-in uses password + single-use server-signed math CAPTCHA across all roles (adapted from UC-02 per owner policy for everyday UX while retaining 5-attempt / 15-minute lockout), Argon2id password hashing, HMAC-hashed HttpOnly session cookies, single-use password reset with session revocation (UC-13), server-side RBAC + IDOR protection, and isolated `ComplaintOwner` table for anonymous complaint privacy.

## Tech Stack

- **Framework:** Next.js 15 (App Router, TypeScript)
- **Database & ORM:** PostgreSQL + Prisma 6
- **Validation & Security:** Zod, `@node-rs/argon2`, `pdfkit`
- **Testing:** Vitest + `embedded-postgres` (real PostgreSQL per test run)

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment:**
   Copy `.env.example` to `.env` and set a random 32+ character `SESSION_SECRET` and `SEED_PASSWORD`:
   ```bash
   cp .env.example .env
   ```
3. **Start PostgreSQL:**
   Either use the bundled local PostgreSQL server (no Docker or system Postgres required):
   ```bash
   npm run db:dev
   ```
   Or start Docker PostgreSQL:
   ```bash
   docker compose up -d
   ```
4. **Apply migrations and generate Prisma client:**
   ```bash
   npx prisma generate
   npx prisma migrate deploy
   ```
5. **Seed demo data (development only):**
   ```bash
   npm run db:seed
   ```
6. **Start the dev server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Demo Credentials & Dev Mail Inbox

When seeded with `.env` (`UNIVERSITY_EMAIL_DOMAINS=university.example.test`):
- **Admin:** `admin@university.example.test`
- **Wardens:** `warden1@university.example.test`, `warden2@university.example.test`
- **Students:** `student1@university.example.test`, `student2@university.example.test`, `student3@university.example.test`
- **Password:** value of `SEED_PASSWORD` in `.env`

In development (`EMAIL_PROVIDER=development`), OTP codes, password reset links, and status alerts are written to `storage/dev-mail/` and can be viewed at [`/dev/mail`](http://localhost:3000/dev/mail).

### Bootstrap a Production Admin

Public Admin registration is never exposed. Create an Admin via CLI (using your production `DATABASE_URL`):
```bash
ADMIN_EMAIL=admin@your-university.edu.pk ADMIN_PASSWORD="your-strong-password" npm run admin:create
```

## Deploying on Vercel (Prisma Database + SMTP OTP)

1. **Connect a Prisma Postgres (or PostgreSQL) database** in Vercel so `DATABASE_URL` (and optionally `DIRECT_URL` / `POSTGRES_URL`) is injected. Both direct `postgresql://` URLs and Prisma Accelerate `prisma+postgres://` URLs are supported (`@prisma/extension-accelerate`).
2. **Set these Vercel Environment Variables (Production):**
   - `DATABASE_URL` (set by Prisma/Postgres integration)
   - `SESSION_SECRET` (random 32+ character string)
   - `APP_URL` (`https://your-app.vercel.app`)
   - `UNIVERSITY_EMAIL_DOMAINS` (comma-separated allowed domains for student registration, e.g. `your-university.edu.pk` or `gmail.com` for testing)
   - `EMAIL_PROVIDER=smtp`
   - `EMAIL_FROM` (e.g. `CampusShield <your-sender@gmail.com>`)
   - `SMTP_HOST` (e.g. `smtp.gmail.com`, `smtp.resend.com`, `smtp-relay.brevo.com`)
   - `SMTP_PORT` (`587` with `SMTP_SECURE=false`, or `465` with `SMTP_SECURE=true`)
   - `SMTP_USER` and `SMTP_PASSWORD` (e.g. Gmail App Password or provider SMTP API key)
3. **Build & migrations:** Vercel automatically runs `npm run vercel-build` ([`scripts/vercel-build.mjs`](scripts/vercel-build.mjs)), which runs `prisma generate`, `prisma migrate deploy`, and `next build`.
4. **Create your first Admin & verify:** Run `npm run admin:create` locally with `DATABASE_URL` pointing to your live database, then open `/api/health` on your Vercel URL to verify DB and SMTP configuration.

## Verification Commands

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

## Documentation

- [Requirements Traceability (UC-01–UC-25)](docs/requirements-traceability.md)
- [Architecture & Sequence Diagrams](docs/architecture.md)
- [Entity-Relationship Diagram](docs/erd.md)
- [Threat Model](docs/threat-model.md)

## Known Limitations & Anonymity Boundary

- **Application-level anonymity:** `ComplaintOwner` isolates complainant identity from Warden and Admin queries, DTOs, reports, PDFs, audit logs, and staff notifications. However, ordinary relational masking does not prevent a privileged database operator with direct SQL access from joining `ComplaintOwner`.
- **File uploads on serverless hosts:** Complaint image attachments (up to 5 MB) are stored as private `BYTEA` blobs in PostgreSQL so they persist reliably across serverless instances without a separate bucket (note: Vercel caps serverless request bodies around 4.5 MB). Configure S3/object storage if larger or high-volume media uploads are needed later.
- **Image EXIF / Malware scanning:** Attachments are validated by magic bytes and size (5 MB max) and stored privately outside `public/`. EXIF metadata is not stripped and no antivirus scanner is integrated.
- **Browser E2E tests:** Automated Vitest unit and PostgreSQL-backed integration tests cover UC-01–UC-13, while Playwright browser E2E tests are not yet added.
