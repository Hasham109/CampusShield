import type { ComplaintStatus } from "@prisma/client";

export const STATUS_LABEL: Record<ComplaintStatus, string> = {
  PENDING: "Pending",
  IN_PROGRESS: "In Progress",
  RESOLVED: "Resolved",
};

export const STAFF_SETTABLE: ComplaintStatus[] = ["IN_PROGRESS", "RESOLVED"];

/**
 * Allowed staff transitions (Warden if assigned, Admin always).
 * Pending -> In Progress | Resolved (direct resolution permitted, documented in README)
 * In Progress -> In Progress (remark only) | Resolved
 * Resolved -> (nothing by staff; only the owning student may reopen to Pending)
 */
export function isStaffTransitionAllowed(from: ComplaintStatus, to: ComplaintStatus): boolean {
  if (!STAFF_SETTABLE.includes(to)) return false;
  if (from === "RESOLVED") return false;
  if (from === "PENDING") return true;
  return from === "IN_PROGRESS";
}

export function canGiveFeedback(status: ComplaintStatus, alreadyGivenThisCycle: boolean): boolean {
  return status === "RESOLVED" && !alreadyGivenThisCycle;
}

export function validRating(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 5;
}
