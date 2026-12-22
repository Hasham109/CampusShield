import { prisma } from "./db";

/** Simple DB-backed fixed-window limiter. Returns true when the action is allowed. */
export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const now = new Date();
  const row = await prisma.rateLimit.findUnique({ where: { key } });
  if (!row || now.getTime() - row.windowStart.getTime() > windowSeconds * 1000) {
    await prisma.rateLimit.upsert({
      where: { key },
      create: { key, count: 1, windowStart: now },
      update: { count: 1, windowStart: now },
    });
    return true;
  }
  if (row.count >= max) return false;
  await prisma.rateLimit.update({ where: { key }, data: { count: { increment: 1 } } });
  return true;
}
