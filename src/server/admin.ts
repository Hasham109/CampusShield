import { z } from "zod";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sendMail } from "@/lib/mail";
import { hashPassword } from "@/lib/password";
import { randomToken } from "@/lib/crypto";
import { badRequest, conflict, forbidden, notFound } from "./errors";
import { issuePasswordSetupLink, normalizeEmail, zodFields } from "./auth";
import { parsePaging, type Actor } from "./complaints";
import { revokeAllSessions } from "./session";
import type { Prisma } from "@prisma/client";

const uuid = (s: string) => /^[0-9a-f-]{36}$/.test(s);

// ---------------- UC-10 Assignment ----------------
export async function assignComplaint(admin: Actor, complaintId: string, wardenId: string, reasonRaw?: string) {
  if (admin.role !== "ADMIN") throw forbidden();
  if (!uuid(complaintId) || !uuid(wardenId)) throw badRequest("Invalid selection");
  const reason = reasonRaw?.trim() || null;
  if (reason && reason.length > 500) throw badRequest("Reason is too long");
  const warden = await prisma.user.findFirst({ where: { id: wardenId, role: "WARDEN", accountStatus: "ACTIVE" } });
  if (!warden) throw badRequest("Choose an active Warden", { wardenId: "Choose an active Warden" });
  const c = await prisma.complaint.findUnique({
    where: { id: complaintId },
    select: { id: true, trackingId: true, status: true, currentWardenId: true, category: { select: { name: true } } },
  });
  if (!c) throw notFound();
  if (c.currentWardenId === wardenId) throw conflict("That Warden is already assigned to this complaint");
  if (!c.currentWardenId && c.status === "RESOLVED")
    throw badRequest("A resolved complaint cannot receive an initial assignment");

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    const swapped = await tx.complaint.updateMany({
      where: { id: c.id, currentWardenId: c.currentWardenId },
      data: { currentWardenId: wardenId, version: { increment: 1 } },
    });
    if (swapped.count !== 1)
      throw conflict("This complaint was just reassigned by someone else. Reload and try again.");
    // History is preserved: close the previous assignment, never delete it.
    await tx.complaintAssignment.updateMany({ where: { complaintId: c.id, endedAt: null }, data: { endedAt: now } });
    await tx.complaintAssignment.create({
      data: {
        complaintId: c.id,
        wardenId,
        assignedByAdminId: admin.id,
        reassignmentReason: c.currentWardenId ? reason : null,
      },
    });
    await audit({
      tx,
      actorUserId: admin.id,
      action: c.currentWardenId ? "COMPLAINT_REASSIGNED" : "COMPLAINT_ASSIGNED",
      entityType: "Complaint",
      entityId: c.id,
      metadata: { fromWardenId: c.currentWardenId, toWardenId: wardenId },
    });
  });
  await sendMail({
    type: "COMPLAINT_ASSIGNED",
    to: warden.email,
    subject: `Complaint assigned: ${c.trackingId}`,
    body: `Complaint ${c.trackingId} (${c.category.name}) has been assigned to you. Sign in to review it.`,
  });
}

// ---------------- UC-11 Users ----------------
const wardenSchema = z
  .object({
    name: z.string().trim().min(2, "Enter a name").max(100),
    email: z.string().trim().email("Enter a valid email").max(254),
    hostel: z.string().trim().max(100).optional().or(z.literal("")),
    department: z.string().trim().max(100).optional().or(z.literal("")),
  })
  .strict();

export async function createWarden(admin: Actor, raw: unknown) {
  const p = wardenSchema.safeParse(raw);
  if (!p.success) throw badRequest("Please fix the highlighted fields", zodFields(p.error));
  const email = normalizeEmail(p.data.email);
  if (await prisma.user.findUnique({ where: { email } })) throw conflict("An account with this email already exists");
  // No usable password is set; the Warden chooses one through the secure reset link.
  const user = await prisma.user.create({
    data: {
      name: p.data.name,
      email,
      hostel: p.data.hostel || null,
      department: p.data.department || null,
      role: "WARDEN",
      accountStatus: "ACTIVE",
      emailVerifiedAt: new Date(),
      passwordHash: await hashPassword(randomToken(32)),
    },
  });
  await audit({
    actorUserId: admin.id,
    action: "USER_CREATED",
    entityType: "User",
    entityId: user.id,
    metadata: { role: "WARDEN" },
  });
  await issuePasswordSetupLink(user);
  return { id: user.id };
}

export async function updateUserDetails(admin: Actor, userId: string, raw: unknown) {
  if (!uuid(userId)) throw notFound();
  const p = z
    .object({
      name: z.string().trim().min(2).max(100),
      hostel: z.string().trim().max(100).optional(),
      department: z.string().trim().max(100).optional(),
    })
    .strict()
    .safeParse(raw);
  if (!p.success) throw badRequest("Please fix the highlighted fields", zodFields(p.error));
  const u = await prisma.user.findUnique({ where: { id: userId } });
  if (!u) throw notFound();
  await prisma.user.update({
    where: { id: userId },
    data: { name: p.data.name, hostel: p.data.hostel ?? u.hostel, department: p.data.department ?? u.department },
  });
  await audit({ actorUserId: admin.id, action: "USER_UPDATED", entityType: "User", entityId: userId });
}

export async function setUserStatus(admin: Actor, userId: string, action: "block" | "unblock" | "deactivate") {
  if (!uuid(userId)) throw notFound();
  if (userId === admin.id) throw badRequest("You cannot change your own account status");
  const u = await prisma.user.findUnique({ where: { id: userId } });
  if (!u) throw notFound();
  if (action === "unblock") {
    if (u.accountStatus !== "BLOCKED") throw badRequest("User is not blocked");
    await prisma.user.update({
      where: { id: userId },
      data: { accountStatus: u.emailVerifiedAt ? "ACTIVE" : "PENDING_VERIFICATION" },
    });
  } else {
    // "Remove" is a soft deactivation so complaint history and audit integrity are preserved.
    await prisma.user.update({
      where: { id: userId },
      data: { accountStatus: action === "block" ? "BLOCKED" : "DISABLED" },
    });
    await revokeAllSessions(userId);
  }
  await audit({
    actorUserId: admin.id,
    action: `USER_${action.toUpperCase()}${action === "deactivate" ? "D" : "ED"}`,
    entityType: "User",
    entityId: userId,
  });
}

export async function deleteUser(admin: Actor, userId: string) {
  if (admin.role !== "ADMIN") throw forbidden();
  if (!uuid(userId)) throw notFound();
  if (userId === admin.id) throw badRequest("You cannot delete your own account");
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, accountStatus: true },
  });
  if (!u) throw notFound();

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    // Unassign active complaints and close open assignment rows while keeping historical records intact.
    await tx.complaint.updateMany({
      where: { currentWardenId: userId },
      data: { currentWardenId: null, version: { increment: 1 } },
    });
    await tx.complaintAssignment.updateMany({
      where: { wardenId: userId, endedAt: null },
      data: { endedAt: now, reassignmentReason: "Assigned user account deleted" },
    });
    await tx.complaintAssignment.updateMany({ where: { wardenId: userId }, data: { wardenId: null } });
    await tx.complaintAssignment.updateMany({
      where: { assignedByAdminId: userId },
      data: { assignedByAdminId: null },
    });
    await tx.complaintStatusHistory.updateMany({ where: { changedByUserId: userId }, data: { changedByUserId: null } });
    await tx.complaintOwner.deleteMany({ where: { studentId: userId } });
    await tx.session.deleteMany({ where: { userId } });
    await tx.otpChallenge.deleteMany({ where: { userId } });
    await tx.passwordResetToken.deleteMany({ where: { userId } });
    await tx.user.delete({ where: { id: userId } });
    await audit({
      tx,
      actorUserId: admin.id,
      action: "USER_DELETED",
      entityType: "User",
      entityId: userId,
      metadata: { deletedRole: u.role, previousStatus: u.accountStatus },
    });
  });
}

export async function listUsers(q: { role?: string | null; page?: string | null }) {
  const { page, pageSize, skip } = parsePaging(q);
  const role = q.role === "STUDENT" || q.role === "WARDEN" || q.role === "ADMIN" ? q.role : undefined;
  const where: Prisma.UserWhereInput = { role };
  const [total, items] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        rollNumber: true,
        hostel: true,
        department: true,
        accountStatus: true,
        lastLoginAt: true,
      },
    }),
  ]);
  return { items, total, page, pageSize };
}

export const listActiveWardens = () =>
  prisma.user.findMany({
    where: { role: "WARDEN", accountStatus: "ACTIVE" },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

// ---------------- UC-11 Categories ----------------
const categorySchema = z
  .object({
    name: z.string().trim().min(2, "Enter a name").max(60),
    description: z.string().trim().max(300).optional(),
  })
  .strict();

export async function createCategory(admin: Actor, raw: unknown) {
  const p = categorySchema.safeParse(raw);
  if (!p.success) throw badRequest("Please fix the highlighted fields", zodFields(p.error));
  try {
    const c = await prisma.category.create({ data: { name: p.data.name, description: p.data.description || null } });
    await audit({ actorUserId: admin.id, action: "CATEGORY_CREATED", entityType: "Category", entityId: c.id });
    return c;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw conflict("A category with that name already exists");
    throw e;
  }
}

export async function updateCategory(admin: Actor, id: string, raw: unknown & { isActive?: boolean }) {
  if (!uuid(id)) throw notFound();
  const p = categorySchema.partial().extend({ isActive: z.boolean().optional() }).strict().safeParse(raw);
  if (!p.success) throw badRequest("Please fix the highlighted fields", zodFields(p.error));
  const exists = await prisma.category.findUnique({ where: { id } });
  if (!exists) throw notFound();
  try {
    await prisma.category.update({
      where: { id },
      data: { name: p.data.name, description: p.data.description, isActive: p.data.isActive },
    });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") throw conflict("A category with that name already exists");
    throw e;
  }
  await audit({
    actorUserId: admin.id,
    action:
      p.data.isActive === undefined
        ? "CATEGORY_UPDATED"
        : p.data.isActive
          ? "CATEGORY_ACTIVATED"
          : "CATEGORY_DEACTIVATED",
    entityType: "Category",
    entityId: id,
  });
}

export async function deleteCategory(admin: Actor, id: string) {
  if (!uuid(id)) throw notFound();
  const open = await prisma.complaint.count({ where: { categoryId: id, status: { not: "RESOLVED" } } });
  const any = await prisma.complaint.count({ where: { categoryId: id } });
  if (open > 0 || any > 0) {
    await audit({
      actorUserId: admin.id,
      action: "CATEGORY_DELETE_REFUSED",
      entityType: "Category",
      entityId: id,
      outcome: "DENIED",
      metadata: { open, total: any },
    });
    throw conflict(
      open > 0
        ? `This category is used by ${open} open complaint(s). Deactivate it or reassign those complaints instead.`
        : "This category is referenced by historical complaints. Deactivate it instead of deleting.",
    );
  }
  await prisma.category.delete({ where: { id } });
  await audit({ actorUserId: admin.id, action: "CATEGORY_DELETED", entityType: "Category", entityId: id });
}

export const listCategories = (activeOnly = false) =>
  prisma.category.findMany({
    where: activeOnly ? { isActive: true } : undefined,
    orderBy: { name: "asc" },
    select: { id: true, name: true, description: true, isActive: true, _count: { select: { complaints: true } } },
  });

// ---------------- UC-12 Reports and audit ----------------
export type ReportFilter = { from?: Date; to?: Date };

export function parseReportFilter(q: { from?: string | null; to?: string | null }): ReportFilter {
  const d = (s?: string | null) => {
    if (!s) return undefined;
    const t = new Date(s);
    return Number.isNaN(t.getTime()) ? undefined : t;
  };
  const from = d(q.from);
  let to = d(q.to);
  if (to) to = new Date(to.getTime() + 24 * 3600_000 - 1); // inclusive end date
  if (from && to && from > to) throw badRequest("The start date must be before the end date");
  return { from, to };
}

export async function buildReport(f: ReportFilter) {
  const created: Prisma.DateTimeFilter | undefined = f.from || f.to ? { gte: f.from, lte: f.to } : undefined;
  const where: Prisma.ComplaintWhereInput = { createdAt: created };
  const [total, byStatus, byCategory, byWardenRaw, resolved, feedback] = await Promise.all([
    prisma.complaint.count({ where }),
    prisma.complaint.groupBy({ by: ["status"], where, _count: { _all: true } }),
    prisma.complaint.groupBy({ by: ["categoryId"], where, _count: { _all: true } }),
    prisma.complaint.groupBy({ by: ["currentWardenId"], where, _count: { _all: true } }),
    prisma.complaint.findMany({
      where: { ...where, firstResolvedAt: { not: null } },
      select: { createdAt: true, firstResolvedAt: true },
    }),
    prisma.feedback.findMany({ where: { complaint: where }, select: { rating: true } }),
  ]);
  const cats = await prisma.category.findMany({ select: { id: true, name: true } });
  const wardens = await prisma.user.findMany({ where: { role: "WARDEN" }, select: { id: true, name: true } });
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const wName = new Map(wardens.map((w) => [w.id, w.name]));
  const status = { PENDING: 0, IN_PROGRESS: 0, RESOLVED: 0 } as Record<string, number>;
  byStatus.forEach((r) => (status[r.status] = r._count._all));
  const durations = resolved.map((r) => r.firstResolvedAt!.getTime() - r.createdAt.getTime());
  const avgResolutionHours = durations.length
    ? durations.reduce((a, b) => a + b, 0) / durations.length / 3600_000
    : null;
  const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  feedback.forEach((x) => (dist[x.rating] += 1));
  return {
    filter: { from: f.from?.toISOString() ?? null, to: f.to?.toISOString() ?? null },
    total,
    byStatus: status,
    byCategory: byCategory
      .map((r) => ({ name: catName.get(r.categoryId) ?? "Unknown", count: r._count._all }))
      .sort((a, b) => b.count - a.count),
    // Definition: grouped by the CURRENT assignee (assignment history is kept separately).
    byWarden: byWardenRaw
      .map((r) => ({
        name: r.currentWardenId ? (wName.get(r.currentWardenId) ?? "Unknown") : "Unassigned",
        count: r._count._all,
      }))
      .sort((a, b) => b.count - a.count),
    // Definition: mean of (first resolution time - creation time) over complaints that were ever resolved.
    avgResolutionHours,
    resolvedCount: durations.length,
    feedback: {
      count: feedback.length,
      average: feedback.length ? feedback.reduce((a, b) => a + b.rating, 0) / feedback.length : null,
      distribution: dist,
    },
  };
}

export async function listAuditLogs(q: {
  action?: string | null;
  outcome?: string | null;
  from?: string | null;
  to?: string | null;
  page?: string | null;
}) {
  const { page, pageSize, skip } = parsePaging({ page: q.page, pageSize: "25" });
  const f = parseReportFilter(q);
  const where: Prisma.AuditLogWhereInput = {
    action: q.action ? { contains: q.action.toUpperCase().slice(0, 60) } : undefined,
    outcome: q.outcome === "SUCCESS" || q.outcome === "FAILURE" || q.outcome === "DENIED" ? q.outcome : undefined,
    createdAt: f.from || f.to ? { gte: f.from, lte: f.to } : undefined,
  };
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: pageSize }),
  ]);
  const ids = [...new Set(rows.map((r) => r.actorUserId).filter((x): x is string => !!x))];
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, role: true },
  });
  const u = new Map(users.map((x) => [x.id, x]));
  const items = rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    action: r.action,
    outcome: r.outcome,
    entityType: r.entityType,
    entityId: r.entityId,
    actor: r.actorUserId
      ? u.get(r.actorUserId)
        ? `${u.get(r.actorUserId)!.name} (${u.get(r.actorUserId)!.role})`
        : "Unknown user"
      : "System / anonymous",
    metadata: r.metadata,
  }));
  return { items, total, page, pageSize };
}
