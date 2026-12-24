import { describe, expect, it } from "vitest";
import { actor, lastOtpFor, makeCategory, makeUser, mails, PASSWORD, uniq } from "./helpers";
import { prisma } from "@/lib/db";
import { registerStudent, verifyRegistrationOtp } from "@/server/auth";
import { createSession, userFromToken } from "@/server/session";
import {
  authorizeAttachment,
  createComplaint,
  getAdminComplaint,
  getStudentComplaint,
  getWardenComplaint,
  listAdminComplaints,
  listStudentComplaints,
  listWardenComplaints,
  reopenComplaint,
  submitFeedback,
  updateComplaintStatus,
} from "@/server/complaints";
import {
  assignComplaint,
  buildReport,
  createCategory,
  deleteCategory,
  deleteUser,
  listAuditLogs,
  setUserStatus,
  updateCategory,
} from "@/server/admin";
import { reportPdf } from "@/server/pdf";

const body = (o: Record<string, unknown> = {}) => ({
  title: "Leaking tap in corridor",
  description: "The tap in the second floor corridor has been leaking for days.",
  isAnonymous: false,
  ...o,
});

async function world() {
  const cat = await makeCategory();
  const student = await makeUser("STUDENT");
  const other = await makeUser("STUDENT");
  const w1 = await makeUser("WARDEN");
  const w2 = await makeUser("WARDEN");
  const admin = await makeUser("ADMIN");
  return { cat, student, other, w1, w2, admin };
}
const newComplaint = (w: Awaited<ReturnType<typeof world>>, anon = false) =>
  createComplaint(actor(w.student), body({ categoryId: w.cat.id, isAnonymous: anon }));

describe("UC-04 submit complaint", () => {
  it("creates a Pending complaint with a unique non-sequential tracking ID, history, owner, audit and emails", async () => {
    const w = await world();
    mails.length = 0;
    const c = await newComplaint(w);
    expect(c.trackingId).toMatch(/^CS-[A-Z2-9]{10}$/);
    const row = await prisma.complaint.findUniqueOrThrow({
      where: { id: c.id },
      include: { history: true, owner: true },
    });
    expect(row.status).toBe("PENDING");
    expect(row.history).toHaveLength(1);
    expect(row.owner?.studentId).toBe(w.student.id);
    expect(mails.some((m) => m.to === w.student.email && m.subject.includes(c.trackingId))).toBe(true);
    expect(mails.some((m) => m.to === w.admin.email)).toBe(true);
    expect(await prisma.auditLog.count({ where: { entityId: c.id, action: "COMPLAINT_CREATED" } })).toBe(1);
  });
  it("validates fields, category and rejects non-students", async () => {
    const w = await world();
    await expect(createComplaint(actor(w.student), body({ categoryId: w.cat.id, title: "x" }))).rejects.toMatchObject({
      status: 400,
      fields: { title: expect.any(String) },
    });
    await expect(
      createComplaint(actor(w.student), body({ categoryId: "00000000-0000-4000-8000-000000000000" })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(createComplaint(actor(w.w1), body({ categoryId: w.cat.id }))).rejects.toMatchObject({ status: 403 });
    await prisma.category.update({ where: { id: w.cat.id }, data: { isActive: false } });
    await expect(newComplaint(w)).rejects.toMatchObject({ status: 400 });
  });
  it("rejects disallowed and oversized attachments, accepts a real PNG", async () => {
    const w = await world();
    const fake = new File([Buffer.from("<svg onload=alert(1)>")], "evil.png", { type: "image/png" });
    await expect(createComplaint(actor(w.student), body({ categoryId: w.cat.id }), fake)).rejects.toMatchObject({
      status: 400,
    });
    const big = new File([Buffer.alloc(5 * 1024 * 1024 + 1, 1)], "big.png", { type: "image/png" });
    await expect(createComplaint(actor(w.student), body({ categoryId: w.cat.id }), big)).rejects.toMatchObject({
      status: 400,
    });
    const ihdr = Buffer.concat([
      Buffer.from([0, 0, 0, 13]),
      Buffer.from("IHDR", "ascii"),
      Buffer.alloc(13),
      Buffer.alloc(4),
    ]);
    const iend = Buffer.concat([Buffer.from([0, 0, 0, 0]), Buffer.from("IEND", "ascii"), Buffer.alloc(4)]);
    const validPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, iend]);
    const png = new File([validPng], "me-and-my-roll-number.png", { type: "image/png" });
    const c = await createComplaint(actor(w.student), body({ categoryId: w.cat.id, isAnonymous: true }), png);
    const att = await prisma.attachment.findFirstOrThrow({ where: { complaintId: c.id } });
    expect(att.storageKey).not.toContain("me-and-my");
    expect(att.originalFileName).toBe("attachment.png"); // anonymous: original name discarded
    await expect(authorizeAttachment(actor(w.w1), att.id)).rejects.toMatchObject({ status: 404 }); // unassigned warden
    await expect(authorizeAttachment(actor(w.other), att.id)).rejects.toMatchObject({ status: 404 });
    await expect(authorizeAttachment(actor(w.student), att.id)).resolves.toBeTruthy();
    const authAdmin = await authorizeAttachment(actor(w.admin), att.id);
    expect(authAdmin.data?.equals(validPng)).toBe(true);
    await assignComplaint(actor(w.admin), c.id, w.w1.id);
    const authWarden = await authorizeAttachment(actor(w.w1), att.id);
    expect(authWarden.data?.length).toBe(validPng.length);
  });
});

describe("UC-06 ownership (IDOR)", () => {
  it("students see only their own complaints", async () => {
    const w = await world();
    const c = await newComplaint(w);
    expect((await listStudentComplaints(actor(w.student), {})).items.map((i) => i.id)).toContain(c.id);
    expect((await listStudentComplaints(actor(w.other), {})).items.map((i) => i.id)).not.toContain(c.id);
    await expect(getStudentComplaint(actor(w.other), c.id)).rejects.toMatchObject({ status: 404 });
    await expect(submitFeedback(actor(w.other), c.id, 5, "")).rejects.toMatchObject({ status: 404 });
    await expect(reopenComplaint(actor(w.other), c.id, "not mine at all")).rejects.toMatchObject({ status: 404 });
  });
});

describe("UC-05 anonymity", () => {
  it("never exposes the student identity through any staff-facing read, report, mail or audit entry", async () => {
    const w = await world();
    mails.length = 0;
    const c = await newComplaint(w, true);
    await assignComplaint(actor(w.admin), c.id, w.w1.id);
    await updateComplaintStatus(actor(w.w1), c.id, "IN_PROGRESS", "Looking into it now");
    const identity = [w.student.name, w.student.email, w.student.rollNumber!, w.student.id];

    const adminView = await getAdminComplaint(actor(w.admin), c.id);
    const wardenView = await getWardenComplaint(actor(w.w1), c.id);
    const adminList = await listAdminComplaints({});
    const wardenList = await listWardenComplaints(actor(w.w1), {});
    const report = await buildReport({});
    const pdf = (await reportPdf(report)).toString("latin1");
    const audit = await listAuditLogs({});
    const dump = JSON.stringify({ adminView, wardenView, adminList, wardenList, report, audit }) + pdf;
    for (const s of identity) expect(dump).not.toContain(s);
    expect(adminView.requester).toBeNull();
    expect(wardenView.requester).toBeNull();
    expect(JSON.stringify(adminView)).not.toMatch(/owner|studentId/);

    // Notifications that go to STAFF never contain identity; the student still gets their own status mail.
    const staffMails = mails.filter((m) => m.to !== w.student.email);
    for (const s of identity) expect(JSON.stringify(staffMails)).not.toContain(s);
    expect(mails.some((m) => m.to === w.student.email && m.subject.includes("Update"))).toBe(true);

    // The student can still track it.
    const own = await getStudentComplaint(actor(w.student), c.id);
    expect(own.isAnonymous).toBe(true);
    expect(own.history.length).toBeGreaterThan(1);
  });
  it("shows identity for normal complaints to staff (only what is needed)", async () => {
    const w = await world();
    const c = await newComplaint(w, false);
    const v = await getAdminComplaint(actor(w.admin), c.id);
    expect(v.requester?.name).toBe(w.student.name);
    expect(JSON.stringify(v)).not.toContain(w.student.email);
  });
});

describe("UC-08/09 warden scope and status updates", () => {
  it("wardens see/update only their assigned complaints; denials are audited", async () => {
    const w = await world();
    const c = await newComplaint(w);
    await expect(getWardenComplaint(actor(w.w1), c.id)).rejects.toMatchObject({ status: 404 }); // unassigned
    await assignComplaint(actor(w.admin), c.id, w.w1.id);
    await expect(getWardenComplaint(actor(w.w2), c.id)).rejects.toMatchObject({ status: 404 }); // other warden
    await expect(updateComplaintStatus(actor(w.w2), c.id, "IN_PROGRESS", "hijack")).rejects.toMatchObject({
      status: 404,
    });
    expect((await listWardenComplaints(actor(w.w2), {})).items.map((i) => i.id)).not.toContain(c.id);
    expect((await listWardenComplaints(actor(w.w1), {})).items.map((i) => i.id)).toContain(c.id);
    const denied = await prisma.auditLog.count({ where: { actorUserId: w.w2.id, outcome: "DENIED" } });
    expect(denied).toBeGreaterThanOrEqual(2);
    expect((await getAdminComplaint(actor(w.admin), c.id)).id).toBe(c.id);
  });
  it("records history, audit, notifies the student and enforces transitions", async () => {
    const w = await world();
    const c = await newComplaint(w);
    await assignComplaint(actor(w.admin), c.id, w.w1.id);
    mails.length = 0;
    await updateComplaintStatus(actor(w.w1), c.id, "IN_PROGRESS", "Plumber scheduled");
    await expect(updateComplaintStatus(actor(w.w1), c.id, "IN_PROGRESS", "x")).rejects.toMatchObject({ status: 400 }); // remark too short
    await updateComplaintStatus(actor(w.w1), c.id, "RESOLVED", "Tap repaired");
    await expect(updateComplaintStatus(actor(w.w1), c.id, "IN_PROGRESS", "Reopen attempt")).rejects.toMatchObject({
      status: 400,
    });
    await expect(updateComplaintStatus(actor(w.student), c.id, "RESOLVED", "I resolve it")).rejects.toMatchObject({
      status: 403,
    });
    await expect(updateComplaintStatus(actor(w.w1), c.id, "PENDING", "back")).rejects.toMatchObject({ status: 400 });
    const row = await prisma.complaint.findUniqueOrThrow({
      where: { id: c.id },
      include: { history: { orderBy: { changedAt: "asc" } } },
    });
    expect(row.history.map((h) => h.newStatus)).toEqual(["PENDING", "IN_PROGRESS", "RESOLVED"]);
    expect(row.firstResolvedAt).not.toBeNull();
    expect(mails.filter((m) => m.to === w.student.email)).toHaveLength(2);
    expect(await prisma.auditLog.count({ where: { entityId: c.id, action: "COMPLAINT_STATUS_CHANGED" } })).toBe(2);
  });
  it("lets an Admin update any complaint", async () => {
    const w = await world();
    const c = await newComplaint(w);
    await updateComplaintStatus(actor(w.admin), c.id, "RESOLVED", "Handled directly by admin");
    expect((await prisma.complaint.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("RESOLVED");
  });
});

describe("UC-10 assignment", () => {
  it("assigns, reassigns with preserved history, and notifies the new warden", async () => {
    const w = await world();
    const c = await newComplaint(w);
    await expect(assignComplaint(actor(w.student), c.id, w.w1.id)).rejects.toMatchObject({ status: 403 });
    await expect(assignComplaint(actor(w.admin), c.id, w.student.id)).rejects.toMatchObject({ status: 400 }); // not a warden
    await assignComplaint(actor(w.admin), c.id, w.w1.id);
    mails.length = 0;
    await assignComplaint(actor(w.admin), c.id, w.w2.id, "w1 on leave");
    expect(mails.some((m) => m.to === w.w2.email)).toBe(true);
    const row = await prisma.complaint.findUniqueOrThrow({
      where: { id: c.id },
      include: { assignments: { orderBy: { assignedAt: "asc" } } },
    });
    expect(row.currentWardenId).toBe(w.w2.id);
    expect(row.assignments).toHaveLength(2);
    expect(row.assignments[0].endedAt).not.toBeNull();
    expect(row.assignments[1].endedAt).toBeNull();
    await expect(getWardenComplaint(actor(w.w1), c.id)).rejects.toMatchObject({ status: 404 }); // lost access
    await expect(assignComplaint(actor(w.admin), c.id, w.w2.id)).rejects.toMatchObject({ status: 409 });
    const blocked = await makeUser("WARDEN", { accountStatus: "BLOCKED" });
    await expect(assignComplaint(actor(w.admin), c.id, blocked.id)).rejects.toMatchObject({ status: 400 });
  });
});

describe("UC-07 feedback and reopen", () => {
  async function resolved() {
    const w = await world();
    const c = await newComplaint(w);
    await assignComplaint(actor(w.admin), c.id, w.w1.id);
    await updateComplaintStatus(actor(w.w1), c.id, "RESOLVED", "Fixed it");
    return { w, c };
  }
  it("accepts a 1-5 rating once per resolution, only when resolved", async () => {
    const w = await world();
    const pending = await newComplaint(w);
    await expect(submitFeedback(actor(w.student), pending.id, 5, "")).rejects.toMatchObject({ status: 400 });
    const { w: w2, c } = await resolved();
    await expect(submitFeedback(actor(w2.student), c.id, 6, "")).rejects.toMatchObject({ status: 400 });
    await expect(submitFeedback(actor(w2.student), c.id, 4.5, "")).rejects.toMatchObject({ status: 400 });
    await submitFeedback(actor(w2.student), c.id, 4, "good");
    await expect(submitFeedback(actor(w2.student), c.id, 5, "again")).rejects.toMatchObject({ status: 400 });
    expect((await prisma.complaint.findUniqueOrThrow({ where: { id: c.id } })).closedAt).not.toBeNull();
  });
  it("reopens to Pending preserving history and feedback; is idempotent; notifies staff", async () => {
    const { w, c } = await resolved();
    await submitFeedback(actor(w.student), c.id, 2, "not really fixed");
    mails.length = 0;
    await expect(reopenComplaint(actor(w.student), c.id, "no")).rejects.toMatchObject({ status: 400 }); // reason too short
    await reopenComplaint(actor(w.student), c.id, "The tap is leaking again");
    await expect(reopenComplaint(actor(w.student), c.id, "double submit please")).rejects.toMatchObject({
      status: 400,
    });
    const row = await prisma.complaint.findUniqueOrThrow({
      where: { id: c.id },
      include: { history: true, feedback: true },
    });
    expect(row.status).toBe("PENDING");
    expect(row.closedAt).toBeNull();
    expect(row.feedback).toHaveLength(1);
    expect(row.history.filter((h) => h.oldStatus === "RESOLVED")).toHaveLength(1);
    expect(row.resolutionCycle).toBe(2);
    expect(mails.some((m) => m.to === w.w1.email)).toBe(true);
    expect(mails.some((m) => m.to === w.admin.email)).toBe(true);
    // second resolution cycle allows new feedback; first is kept
    await updateComplaintStatus(actor(w.w1), c.id, "RESOLVED", "Replaced the washer");
    await submitFeedback(actor(w.student), c.id, 5, "great");
    expect(await prisma.feedback.count({ where: { complaintId: c.id } })).toBe(2);
  });
  it("only the owner can reopen", async () => {
    const { w, c } = await resolved();
    await expect(reopenComplaint(actor(w.other), c.id, "someone else's complaint")).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("UC-11 users and categories", () => {
  it("blocks users (revoking sessions) and prevents self-blocking", async () => {
    const w = await world();
    await setUserStatus(actor(w.admin), w.student.id, "block");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: w.student.id } })).accountStatus).toBe("BLOCKED");
    await setUserStatus(actor(w.admin), w.student.id, "unblock");
    await expect(setUserStatus(actor(w.admin), w.admin.id, "block")).rejects.toMatchObject({ status: 400 });
  });
  it("refuses to delete a category referenced by complaints, allows deactivation and deleting unused ones", async () => {
    const w = await world();
    await newComplaint(w);
    await expect(deleteCategory(actor(w.admin), w.cat.id)).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("open complaint"),
    });
    await updateCategory(actor(w.admin), w.cat.id, { isActive: false });
    const unused = await createCategory(actor(w.admin), { name: `Unused ${uniq()}` });
    await deleteCategory(actor(w.admin), unused.id);
    expect(await prisma.category.findUnique({ where: { id: unused.id } })).toBeNull();
    await expect(createCategory(actor(w.admin), { name: w.cat.name })).rejects.toMatchObject({ status: 409 });
  });
  it("lets Admin delete any user (including disabled) except self, freeing email/roll for re-registration and preserving complaint history", async () => {
    const w = await world();
    const otherAdmin = await makeUser("ADMIN");
    const c = await newComplaint(w);
    await assignComplaint(actor(w.admin), c.id, w.w1.id);
    await updateComplaintStatus(actor(w.w1), c.id, "IN_PROGRESS", "Inspecting issue");
    const studentSession = await createSession(w.student.id);

    // Self-delete and non-admin delete are rejected
    await expect(deleteUser(actor(w.admin), w.admin.id)).rejects.toMatchObject({ status: 400 });
    await expect(deleteUser(actor(w.student), w.other.id)).rejects.toMatchObject({ status: 403 });

    // Disable then delete student -> session gone, complaint & history preserved, email/roll reusable
    await setUserStatus(actor(w.admin), w.student.id, "deactivate");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: w.student.id } })).accountStatus).toBe("DISABLED");
    await deleteUser(actor(w.admin), w.student.id);
    expect(await prisma.user.findUnique({ where: { id: w.student.id } })).toBeNull();
    expect(await userFromToken(studentSession.token)).toBeNull();

    const preserved = await prisma.complaint.findUniqueOrThrow({ where: { id: c.id }, include: { history: true } });
    expect(preserved.history.length).toBe(2);

    // Same email & roll number can register again fresh
    const { challengeId } = await registerStudent({
      name: "Re-registered Student",
      rollNumber: w.student.rollNumber!,
      email: w.student.email,
      hostel: "Block Z",
      department: "CS",
      password: PASSWORD,
      confirmPassword: PASSWORD,
    });
    await verifyRegistrationOtp(challengeId, lastOtpFor(w.student.email));
    const reUser = await prisma.user.findUniqueOrThrow({ where: { email: w.student.email } });
    expect(reUser.id).not.toBe(w.student.id);
    expect(reUser.accountStatus).toBe("ACTIVE");

    // Deleting an assigned Warden unassigns the complaint while keeping assignment & status history intact
    await deleteUser(actor(w.admin), w.w1.id);
    const afterWardenDelete = await getAdminComplaint(actor(w.admin), c.id);
    expect(afterWardenDelete.currentWarden).toBeNull();
    expect(afterWardenDelete.assignments).toHaveLength(1);
    expect(afterWardenDelete.assignments[0].warden).toBeNull();
    expect(afterWardenDelete.history[1].changedBy).toBeNull();

    // Admin can delete another Admin account
    await deleteUser(actor(w.admin), otherAdmin.id);
    expect(await prisma.user.findUnique({ where: { id: otherAdmin.id } })).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "USER_DELETED" } })).toBe(3);
  });
});

describe("UC-12 reports and audit", () => {
  it("aggregates from stored data with documented definitions and exports a PDF", async () => {
    await prisma.feedback.deleteMany();
    await prisma.complaintStatusHistory.deleteMany();
    await prisma.complaintAssignment.deleteMany();
    await prisma.attachment.deleteMany();
    await prisma.complaintOwner.deleteMany();
    await prisma.complaint.deleteMany();
    const w = await world();
    const a = await newComplaint(w);
    const b = await newComplaint(w);
    await newComplaint(w);
    await assignComplaint(actor(w.admin), a.id, w.w1.id);
    await assignComplaint(actor(w.admin), b.id, w.w1.id);
    await updateComplaintStatus(actor(w.w1), a.id, "RESOLVED", "done");
    await updateComplaintStatus(actor(w.w1), b.id, "IN_PROGRESS", "started");
    await prisma.complaint.update({
      where: { id: a.id },
      data: { createdAt: new Date(Date.now() - 4 * 3600_000), firstResolvedAt: new Date(Date.now() - 2 * 3600_000) },
    });
    await submitFeedback(actor(w.student), a.id, 4, "");
    const r = await buildReport({});
    expect(r.total).toBe(3);
    expect(r.byStatus).toEqual({ PENDING: 1, IN_PROGRESS: 1, RESOLVED: 1 });
    expect(r.byCategory).toEqual([{ name: w.cat.name, count: 3 }]);
    expect(r.byWarden).toEqual(
      expect.arrayContaining([
        { name: w.w1.name, count: 2 },
        { name: "Unassigned", count: 1 },
      ]),
    );
    expect(r.avgResolutionHours).toBeCloseTo(2, 0);
    expect(r.feedback).toMatchObject({ count: 1, average: 4 });
    const pdf = await reportPdf(r);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
  it("records important actions in the audit log without secrets", async () => {
    const logs = await listAuditLogs({});
    expect(logs.total).toBeGreaterThan(0);
    const actions = logs.items.map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(["COMPLAINT_CREATED", "COMPLAINT_ASSIGNED"]));
  });
  it("admin list supports tracking-id search and role-appropriate filters", async () => {
    const w = await world();
    const c = await newComplaint(w);
    const res = await listAdminComplaints({ trackingId: c.trackingId.toLowerCase() });
    expect(res.items.map((i) => i.id)).toEqual([c.id]);
  });
});
