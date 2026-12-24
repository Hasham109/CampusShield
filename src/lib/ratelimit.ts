import { prisma } from "./db";

/**
 * Atomic PostgreSQL fixed-window rate limiter.
 * Uses a single INSERT ... ON CONFLICT DO UPDATE statement to eliminate TOCTOU races.
 */
export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - windowSeconds * 1000);
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart")
    VALUES (${key}, 1, ${now})
    ON CONFLICT ("key") DO UPDATE
    SET
      "count" = CASE
        WHEN "RateLimit"."windowStart" < ${cutoff} THEN 1
        ELSE "RateLimit"."count" + 1
      END,
      "windowStart" = CASE
        WHEN "RateLimit"."windowStart" < ${cutoff} THEN ${now}
        ELSE "RateLimit"."windowStart"
      END
    RETURNING "count"
  `;
  // Opportunistic cleanup of stale CAPTCHA nonces and expired windows (~2% of calls).
  if (Math.random() < 0.02) {
    void pruneRateLimits().catch(() => {});
  }
  return (rows[0]?.count ?? 1) <= max;
}

/** Removes expired CAPTCHA replay keys (>1h) and stale rate-limit windows (>24h). */
export async function pruneRateLimits(): Promise<void> {
  const now = Date.now();
  await prisma.rateLimit.deleteMany({
    where: {
      OR: [
        { key: { startsWith: "captcha:" }, windowStart: { lt: new Date(now - 3600_000) } },
        { windowStart: { lt: new Date(now - 24 * 3600_000) } },
      ],
    },
  });
}
