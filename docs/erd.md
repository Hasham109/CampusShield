# Entity-relationship diagram (implemented tables)

```mermaid
erDiagram
  User ||--o{ Session : has
  User ||--o{ OtpChallenge : has
  User ||--o{ PasswordResetToken : has
  User ||--o{ ComplaintOwner : "files (privacy boundary)"
  Category ||--o{ Complaint : classifies
  Complaint ||--o| ComplaintOwner : "owned via"
  Complaint ||--o{ ComplaintAssignment : "assignment history"
  User ||--o{ ComplaintAssignment : "warden / assigned-by admin"
  Complaint }o--o| User : "current warden"
  Complaint ||--o{ ComplaintStatusHistory : "append-only"
  Complaint ||--o{ Attachment : has
  Complaint ||--o{ Feedback : "one per resolution cycle"
  AuditLog }o--o| User : actor
  NotificationOutbox
  RateLimit
```
Deletion is never cascaded onto complaints, history, or audit records. Categories are deactivated when referenced; when Admin deletes a user account (any account except their own), authentication/ownership links are removed so the email/roll number can re-register while complaint, assignment, and status history remain preserved (`ON DELETE SET NULL`).
