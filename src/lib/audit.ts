import { prisma } from "./db";
import type { Prisma } from "@prisma/client";

/** Append-only audit writer. NEVER pass passwords, OTPs, tokens or anonymous identity in metadata. */
export async function audit(entry: {
  actorUserId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  outcome?: "SUCCESS" | "FAILURE" | "DENIED";
  metadata?: Record<string, unknown>;
  tx?: Prisma.TransactionClient;
}): Promise<void> {
  const db = entry.tx ?? prisma;
  await db.auditLog.create({
    data: {
      actorUserId: entry.actorUserId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      outcome: entry.outcome ?? "SUCCESS",
      metadata: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}
