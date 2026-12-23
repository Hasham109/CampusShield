# Requirements traceability

Source: *CampusShield – Use Cases and Use Case Diagram* (UC-01 – UC-12 are **source requirements**; UC-13 – UC-25 are **proposed extensions**, not stated in the PDF).

> **Product-owner policy note on UC-02 / UC-03:** The source PDF specifies OTP on every login. By explicit product-owner decision for real-world user experience, email OTP (`UC-03`) is enforced during student registration (`UC-01`), while sign-in (`UC-02`) uses email + password + a single-use server-signed CAPTCHA (`captcha.ts`).

Status legend: ✅ implemented and tested · ⏳ planned (not implemented).

| UC | Use case | Class | Release | Status | UI | Server operation | Data | Roles | Tests |
|---|---|---|---|---|---|---|---|---|---|
| 01 | Register Account | Source | 1 | ✅ | `/register` | `POST /api/auth/register`, `/verify-registration-otp` → `auth.registerStudent` | User, OtpChallenge, AuditLog | Student | tests/auth.test.ts |
| 02 | Login | Source (adapted) | 1 | ✅ | `/login` | `GET /api/auth/captcha`, `POST /api/auth/login`, `/logout` | User, Session, RateLimit, AuditLog | All | tests/auth.test.ts |
| 03 | Verify OTP (Registration 2FA) | Source (adapted) | 1 | ✅ | OTP step in `/register` | `auth.checkOtp`, `/resend-otp` | OtpChallenge | Notification Svc | tests/auth.test.ts |
| 04 | Submit Complaint | Source | 1 | ✅ | `/student/new` | `POST /api/complaints` | Complaint, ComplaintOwner, Attachment, StatusHistory | Student | tests/complaints.test.ts |
| 05 | Submit Anonymous Complaint | Source (extends 04) | 1 | ✅ | checkbox on `/student/new` | same; owner link isolated in `ComplaintOwner` | ComplaintOwner | Student | anonymity tests |
| 06 | Track Complaint Status | Source | 1 | ✅ | `/student/complaints[/id]` | `GET /api/student/complaints[/:id]` | Complaint, History | Student | ownership tests |
| 07 | Give Feedback on Resolution | Source | 1 | ✅ | complaint detail | `POST …/feedback`, `POST …/reopen` (shared `reopenComplaint`) | Feedback | Student | feedback/reopen tests |
| 08 | View Assigned Complaints | Source | 1 | ✅ | `/warden` | `GET /api/warden/complaints[/:id]` | Complaint.currentWardenId | Warden | warden scope tests |
| 09 | Update Complaint Status | Source | 1 | ✅ | complaint detail | `PATCH …/status` | History, AuditLog, Outbox | Warden, Admin | status tests |
| 10 | Assign Complaint to Warden | Source | 1 | ✅ | `/admin/unassigned`, admin detail | `POST …/assign`, `…/reassign` | ComplaintAssignment | Admin | assignment tests |
| 11 | Manage Users and Categories | Source | 1 | ✅ | `/admin/users`, `/admin/categories` | `/api/admin/users`, `/api/admin/categories` | User, Category | Admin | UC-11 tests |
| 12 | View Reports and Audit Logs | Source | 1 | ✅ | `/admin/reports`, `/admin/audit` | `GET /api/admin/reports[/export.pdf]`, `/audit-logs` | all aggregates, AuditLog | Admin | UC-12 tests |
| 13 | Forgot / Reset Password | Proposed | 1 | ✅ | `/forgot-password`, `/reset-password` | `POST /api/auth/forgot-password`, `/reset-password` | PasswordResetToken | All | tests/auth.test.ts |
| 14 | Manage Own Profile | Proposed | 2 | ⏳ | – | – | – | – | – |
| 15 | Search and Filter | Proposed | 2 | ⏳ (basic status/category/tracking-ID filters exist from UC-06/08/10) | – | – | – | – | – |
| 16 | Reopen Resolved Complaint | Proposed | 2 | ⏳ dedicated screen (the shared service already exists via UC-07) | – | – | – | – | – |
| 17 | Internal Staff Notes | Proposed | 2 | ⏳ | – | – | – | – | – |
| 18 | Add Supporting Evidence | Proposed | 2 | ⏳ | – | – | – | – | – |
| 19 | Notification Center | Proposed | 2 | ⏳ | – | – | – | – | – |
| 20 | Notification Preferences | Proposed | 3 | ⏳ | – | – | – | – | – |
| 21 | Request Escalation | Proposed | 3 | ⏳ | – | – | – | – | – |
| 22 | Priority and SLA | Proposed | 3 | ⏳ | – | – | – | – | – |
| 23 | Monitor Overdue | Proposed | 3 | ⏳ | – | – | – | – | – |
| 24 | Receipt / Progress PDF | Proposed | 2 | ⏳ | – | – | – | – | – |
| 25 | Help Articles / FAQs | Proposed | 3 | ⏳ | – | – | – | – | – |

Per the master prompt, Release 2 and 3 are deliberately not started until the Release 1 gate is accepted.
