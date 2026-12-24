import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { ComplaintStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sendMail } from "@/lib/mail";
import { generateTrackingId } from "@/lib/crypto";
import { rateLimit } from "@/lib/ratelimit";
import { badRequest, conflict, forbidden, notFound, tooMany } from "./errors";
import { validateUpload } from "./attachments";
import { canGiveFeedback, isStaffTransitionAllowed, STATUS_LABEL, validRating } from "./workflow";
import { zodFields } from "./auth";

export type Actor = { id: string; role: "STUDENT" | "WARDEN" | "ADMIN"; name?: string };

export const complaintSchema = z
  .object({
    categoryId: z.string().uuid("Choose a category"),
    title: z
      .string()
      .trim()
      .min(5, "Title must be at least 5 characters")
      .max(120, "Title must be at most 120 characters"),
    description: z
      .string()
      .trim()
      .min(20, "Describe the problem in at least 20 characters")
      .max(4000, "Description must be at most 4000 characters"),
    isAnonymous: z.boolean().default(false),
  })
  .strict();

const PAGE_SIZE_MAX = 50;
export function parsePaging(q: { page?: string | null; pageSize?: string | null }) {
  const page = Math.max(1, Number.parseInt(q.page ?? "1", 10) || 1);
  const pageSize = Math.min(PAGE_SIZE_MAX, Math.max(1, Number.parseInt(q.pageSize ?? "10", 10) || 10));
  return { page, pageSize, skip: (page - 1) * pageSize };
}
const STATUSES = ["PENDING", "IN_PROGRESS", "RESOLVED"] as const;
export function parseStatus(s?: string | null): ComplaintStatus | undefined {
  return STATUSES.includes(s as ComplaintStatus) ? (s as ComplaintStatus) : undefined;
}

// ---------------- DTOs: explicit selects are the privacy boundary ----------------
const historySelect = {
  oldStatus: true,
  newStatus: true,
  remark: true,
  changedAt: true,
  changedBy: { select: { role: true } }, // never expose staff/student names here
} satisfies Prisma.ComplaintStatusHistorySelect;

const baseSelect = {
  id: true,
  trackingId: true,
  title: true,
  description: true,
  status: true,
  isAnonymous: true,
  createdAt: true,
  updatedAt: true,
  resolvedAt: true,
  closedAt: true,
  resolutionCycle: true,
  category: { select: { id: true, name: true } },
  attachments: { select: { id: true, originalFileName: true, mimeType: true, sizeBytes: true } },
  history: { select: historySelect, orderBy: { changedAt: "asc" as const } },
} satisfies Prisma.ComplaintSelect;

/** Staff view: NO `owner` relation is selected. Identity for non-anonymous complaints is fetched separately. */
const staffSelect = {
  ...baseSelect,
  currentWarden: { select: { id: true, name: true } },
  assignments: {
    select: { assignedAt: true, endedAt: true, reassignmentReason: true, warden: { select: { name: true } } },
    orderBy: { assignedAt: "asc" as const },
  },
} satisfies Prisma.ComplaintSelect;

const studentSelect = {
  ...baseSelect,
  feedback: { select: { cycle: true, rating: true, comment: true, createdAt: true } },
} satisfies Prisma.ComplaintSelect;

type StaffRow = Prisma.ComplaintGetPayload<{ select: typeof staffSelect }>;

async function withIdentityForStaff(row: StaffRow) {
  let requester: { name: string; rollNumber: string | null; hostel: string | null } | null = null;
  if (!row.isAnonymous) {
    const o = await prisma.complaintOwner.findUnique({
      where: { complaintId: row.id },
      select: { student: { select: { name: true, rollNumber: true, hostel: true } } },
    });
    requester = o?.student ?? null;
  }
  // For anonymous complaints `requester` is always null and no owner data was ever loaded.
  return { ...row, requester };
}

const ownedBy = (studentId: string): Prisma.ComplaintWhereInput => ({ owner: { is: { studentId } } });

// ---------------- UC-04 / UC-05 Create ----------------
export async function createComplaint(student: Actor, raw: unknown, file?: File | null) {
  if (student.role !== "STUDENT") throw forbidden();
  const parsed = complaintSchema.safeParse(raw);
  if (!parsed.success) throw badRequest("Please fix the highlighted fields", zodFields(parsed.error));
  const d = parsed.data;
  if (!(await rateLimit(`complaint:${student.id}`, 10, 3600))) throw tooMany();

  const category = await prisma.category.findUnique({ where: { id: d.categoryId } });
  if (!category || !category.isActive)
    throw badRequest("Please fix the highlighted fields", { categoryId: "Choose an active category" });

  const upload = file && file.size > 0 ? await validateUpload(file) : null;
  const storageKey = upload ? `${randomUUID()}.${upload.image.ext}` : null;

  let created: { id: string; trackingId: string } | null = null;
  for (let attempt = 0; attempt < 5 && !created; attempt++) {
    try {
      created = await prisma.$transaction(async (tx) => {
        const c = await tx.complaint.create({
          data: {
            trackingId: generateTrackingId(),
            categoryId: d.categoryId,
            title: d.title,
            description: d.description,
            isAnonymous: d.isAnonymous,
          },
        });
        await tx.complaintOwner.create({ data: { complaintId: c.id, studentId: student.id } });
        await tx.complaintStatusHistory.create({
          data: {
            complaintId: c.id,
            oldStatus: null,
            newStatus: "PENDING",
            remark: "Complaint submitted",
            changedByUserId: student.id,
          },
        });
        if (upload && storageKey) {
          await tx.attachment.create({
            data: {
              complaintId: c.id,
              storageKey,
              mimeType: upload.image.mime,
              sizeBytes: upload.buffer.length,
              data: new Uint8Array(upload.buffer),
              // Anonymous complaints never keep the original filename (it can identify the author).
              originalFileName: d.isAnonymous ? `attachment.${upload.image.ext}` : upload.displayName,
            },
          });
        }
        // Audit metadata carries no identity-bearing fields; actor is omitted for anonymous complaints.
        await audit({
          tx,
          actorUserId: d.isAnonymous ? null : student.id,
          action: "COMPLAINT_CREATED",
          entityType: "Complaint",
          entityId: c.id,
          metadata: { anonymous: d.isAnonymous },
        });
        return { id: c.id, trackingId: c.trackingId };
      });
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e; // retry on tracking-id collision only
    }
  }
  if (!created) throw conflict("Could not generate a tracking ID. Please try again.");

  const studentUser = await prisma.user.findUnique({ where: { id: student.id }, select: { email: true } });
  if (studentUser) {
    await sendMail({
      type: "COMPLAINT_SUBMITTED",
      to: studentUser.email,
      subject: `Complaint received: ${created.trackingId}`,
      body: `Your complaint "${d.title}" was submitted. Tracking ID: ${created.trackingId}. Status: Pending.`,
    });
  }
  await notifyAdmins(
    "NEW_COMPLAINT",
    `New complaint ${created.trackingId}`,
    `A new ${category.name} complaint (${created.trackingId}) needs assignment.`,
  );
  return created;
}

export async function notifyAdmins(type: string, subject: string, body: string) {
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", accountStatus: "ACTIVE" },
    select: { email: true },
  });
  for (const a of admins) await sendMail({ type, to: a.email, subject, body });
}

// ---------------- Student reads (UC-06) ----------------
export async function listStudentComplaints(
  student: Actor,
  q: { status?: string | null; categoryId?: string | null; page?: string | null },
) {
  const { page, pageSize, skip } = parsePaging(q);
  const where: Prisma.ComplaintWhereInput = {
    ...ownedBy(student.id),
    status: parseStatus(q.status),
    categoryId: q.categoryId && /^[0-9a-f-]{36}$/.test(q.categoryId) ? q.categoryId : undefined,
  };
  const [total, items] = await Promise.all([
    prisma.complaint.count({ where }),
    prisma.complaint.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
      select: {
        id: true,
        trackingId: true,
        title: true,
        status: true,
        isAnonymous: true,
        createdAt: true,
        updatedAt: true,
        category: { select: { name: true } },
      },
    }),
  ]);
  return { items, total, page, pageSize };
}

export async function getStudentComplaint(student: Actor, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw notFound();
  const c = await prisma.complaint.findFirst({ where: { id, ...ownedBy(student.id) }, select: studentSelect });
  if (!c) throw notFound();
  return c;
}

// ---------------- Warden reads (UC-08) ----------------
export async function listWardenComplaints(
  warden: Actor,
  q: { status?: string | null; categoryId?: string | null; page?: string | null },
) {
  const { page, pageSize, skip } = parsePaging(q);
  const where: Prisma.ComplaintWhereInput = {
    currentWardenId: warden.id,
    status: parseStatus(q.status),
    categoryId: q.categoryId && /^[0-9a-f-]{36}$/.test(q.categoryId) ? q.categoryId : undefined,
  };
  const [total, items] = await Promise.all([
    prisma.complaint.count({ where }),
    prisma.complaint.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip,
      take: pageSize,
      select: {
        id: true,
        trackingId: true,
        title: true,
        status: true,
        isAnonymous: true,
        createdAt: true,
        updatedAt: true,
        category: { select: { name: true } },
      },
    }),
  ]);
  return { items, total, page, pageSize };
}

export async function getWardenComplaint(warden: Actor, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw notFound();
  const c = await prisma.complaint.findFirst({ where: { id, currentWardenId: warden.id }, select: staffSelect });
  if (!c) {
    await audit({
      actorUserId: warden.id,
      action: "COMPLAINT_ACCESS_DENIED",
      entityType: "Complaint",
      entityId: id,
      outcome: "DENIED",
    });
    throw notFound();
  }
  return withIdentityForStaff(c);
}

// ---------------- Admin reads ----------------
export async function listAdminComplaints(q: {
  status?: string | null;
  categoryId?: string | null;
  wardenId?: string | null;
  unassigned?: boolean;
  trackingId?: string | null;
  page?: string | null;
}) {
  const { page, pageSize, skip } = parsePaging(q);
  const where: Prisma.ComplaintWhereInput = {
    status: parseStatus(q.status),
    categoryId: q.categoryId && /^[0-9a-f-]{36}$/.test(q.categoryId) ? q.categoryId : undefined,
    currentWardenId: q.unassigned ? null : q.wardenId && /^[0-9a-f-]{36}$/.test(q.wardenId) ? q.wardenId : undefined,
    trackingId: q.trackingId ? { contains: q.trackingId.trim().toUpperCase().slice(0, 20) } : undefined,
  };
  const [total, items] = await Promise.all([
    prisma.complaint.count({ where }),
    prisma.complaint.findMany({
      where,
      orderBy: { createdAt: q.unassigned ? "asc" : "desc" },
      skip,
      take: pageSize,
      select: {
        id: true,
        trackingId: true,
        title: true,
        status: true,
        isAnonymous: true,
        createdAt: true,
        updatedAt: true,
        category: { select: { name: true } },
        currentWarden: { select: { id: true, name: true } },
      },
    }),
  ]);
  return { items, total, page, pageSize };
}

export async function getAdminComplaint(admin: Actor, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw notFound();
  const c = await prisma.complaint.findUnique({ where: { id }, select: staffSelect });
  if (!c) throw notFound();
  return withIdentityForStaff(c);
}

// ---------------- Attachments (authorized download) ----------------
export async function authorizeAttachment(user: Actor, attachmentId: string) {
  if (!/^[0-9a-f-]{36}$/.test(attachmentId)) throw notFound();
  const a = await prisma.attachment.findUnique({
    where: { id: attachmentId },
    select: {
      storageKey: true,
      mimeType: true,
      originalFileName: true,
      data: true,
      complaint: { select: { id: true, currentWardenId: true, owner: { select: { studentId: true } } } },
    },
  });
  if (!a) throw notFound();
  const c = a.complaint;
  const allowed =
    user.role === "ADMIN" ||
    (user.role === "WARDEN" && c.currentWardenId === user.id) ||
    (user.role === "STUDENT" && c.owner?.studentId === user.id);
  if (!allowed) {
    await audit({
      actorUserId: user.id,
      action: "ATTACHMENT_ACCESS_DENIED",
      entityType: "Complaint",
      entityId: c.id,
      outcome: "DENIED",
    });
    throw notFound();
  }
  return {
    storageKey: a.storageKey,
    mimeType: a.mimeType,
    fileName: a.originalFileName,
    data: a.data ? Buffer.from(a.data) : null,
  };
}

// ---------------- UC-09 Update status ----------------
export async function updateComplaintStatus(actor: Actor, id: string, toStatusRaw: string, remarkRaw: string) {
  if (actor.role === "STUDENT") throw forbidden();
  const to = parseStatus(toStatusRaw);
  const remark = (remarkRaw ?? "").trim();
  if (!to) throw badRequest("Choose a valid status", { status: "Choose In Progress or Resolved" });
  if (remark.length < 3 || remark.length > 1000)
    throw badRequest("A remark between 3 and 1000 characters is required", {
      remark: "Enter a remark (3-1000 characters)",
    });

  const c = await prisma.complaint.findUnique({
    where: { id },
    select: {
      id: true,
      trackingId: true,
      status: true,
      version: true,
      isAnonymous: true,
      currentWardenId: true,
      firstResolvedAt: true,
    },
  });
  if (!c || (actor.role === "WARDEN" && c.currentWardenId !== actor.id)) {
    if (c)
      await audit({
        actorUserId: actor.id,
        action: "COMPLAINT_UPDATE_DENIED",
        entityType: "Complaint",
        entityId: id,
        outcome: "DENIED",
      });
    throw notFound();
  }
  if (!isStaffTransitionAllowed(c.status, to)) {
    throw badRequest(`A ${STATUS_LABEL[c.status]} complaint cannot be changed to ${STATUS_LABEL[to]}.`, {
      status: "Transition not allowed",
    });
  }
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    // Optimistic concurrency: only succeeds if nobody else changed the complaint meanwhile.
    const r = await tx.complaint.updateMany({
      where: { id, version: c.version, status: c.status },
      data: {
        status: to,
        version: { increment: 1 },
        ...(to === "RESOLVED" ? { resolvedAt: now, firstResolvedAt: c.firstResolvedAt ?? now } : {}),
      },
    });
    if (r.count !== 1) throw conflict("This complaint was just updated by someone else. Reload and try again.");
    await tx.complaintStatusHistory.create({
      data: { complaintId: id, oldStatus: c.status, newStatus: to, remark, changedByUserId: actor.id },
    });
    await audit({
      tx,
      actorUserId: actor.id,
      action: "COMPLAINT_STATUS_CHANGED",
      entityType: "Complaint",
      entityId: id,
      metadata: { from: c.status, to },
    });
  });
  await notifyOwner(
    id,
    "STATUS_CHANGED",
    `Update on complaint ${c.trackingId}`,
    `Your complaint ${c.trackingId} is now ${STATUS_LABEL[to]}.\nRemark: ${remark}`,
  );
}

/** Sends mail to the owning student without revealing owner identity to the caller. */
async function notifyOwner(complaintId: string, type: string, subject: string, body: string) {
  const o = await prisma.complaintOwner.findUnique({
    where: { complaintId },
    select: { student: { select: { email: true } } },
  });
  if (o) await sendMail({ type, to: o.student.email, subject, body });
}

// ---------------- UC-07 Feedback / UC-07 alt reopen ----------------
export async function submitFeedback(student: Actor, id: string, rating: unknown, commentRaw: unknown) {
  if (!validRating(rating)) throw badRequest("Rating must be a whole number from 1 to 5", { rating: "Choose 1-5" });
  const comment = typeof commentRaw === "string" ? commentRaw.trim() : "";
  if (comment.length > 1000) throw badRequest("Comment is too long", { comment: "Max 1000 characters" });
  const c = await getStudentComplaint(student, id); // enforces ownership
  await prisma
    .$transaction(async (tx) => {
      const existing = await tx.feedback.findUnique({
        where: { complaintId_cycle: { complaintId: c.id, cycle: c.resolutionCycle } },
      });
      if (!canGiveFeedback(c.status, !!existing))
        throw badRequest("Feedback is available once, after the complaint is resolved.");
      await tx.feedback.create({
        data: { complaintId: c.id, cycle: c.resolutionCycle, rating, comment: comment || null },
      });
      await tx.complaint.update({ where: { id: c.id }, data: { closedAt: new Date() } });
      await audit({
        tx,
        actorUserId: student.id,
        action: "FEEDBACK_SUBMITTED",
        entityType: "Complaint",
        entityId: c.id,
        metadata: { rating },
      });
    })
    .catch((e) => {
      if ((e as { code?: string }).code === "P2002")
        throw badRequest("Feedback was already submitted for this resolution.");
      throw e;
    });
}

/** Single reopening service: used by the Release 1 feedback journey and by UC-16 in Release 2. */
export async function reopenComplaint(student: Actor, id: string, reasonRaw: unknown) {
  const reason = typeof reasonRaw === "string" ? reasonRaw.trim() : "";
  if (reason.length < 5 || reason.length > 1000)
    throw badRequest("Please explain why (5-1000 characters)", { reason: "Enter a reason (5-1000 characters)" });
  const c = await getStudentComplaint(student, id); // ownership
  const full = await prisma.complaint.findUniqueOrThrow({
    where: { id: c.id },
    select: { trackingId: true, currentWardenId: true, currentWarden: { select: { email: true } } },
  });
  await prisma.$transaction(async (tx) => {
    // Atomic + idempotent: only one concurrent request can flip RESOLVED -> PENDING.
    const r = await tx.complaint.updateMany({
      where: { id: c.id, status: "RESOLVED" },
      data: {
        status: "PENDING",
        closedAt: null,
        resolvedAt: null,
        resolutionCycle: { increment: 1 },
        version: { increment: 1 },
      },
    });
    if (r.count !== 1) throw badRequest("Only a resolved complaint can be reopened.");
    await tx.complaintStatusHistory.create({
      data: {
        complaintId: c.id,
        oldStatus: "RESOLVED",
        newStatus: "PENDING",
        remark: `Reopened by student: ${reason}`,
        changedByUserId: student.id,
      },
    });
    await audit({
      tx,
      actorUserId: c.isAnonymous ? null : student.id,
      action: "COMPLAINT_REOPENED",
      entityType: "Complaint",
      entityId: c.id,
    });
  });
  const body = `Complaint ${full.trackingId} was reopened by the complainant and is Pending again.\nReason: ${reason}`;
  if (full.currentWarden)
    await sendMail({
      type: "COMPLAINT_REOPENED",
      to: full.currentWarden.email,
      subject: `Complaint reopened: ${full.trackingId}`,
      body,
    });
  await notifyAdmins("COMPLAINT_REOPENED", `Complaint reopened: ${full.trackingId}`, body);
}
