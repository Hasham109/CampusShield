/* One-time Admin bootstrap. Reads ADMIN_EMAIL / ADMIN_PASSWORD from the environment; never exposed over HTTP. */
import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || "Administrator";
  if (!email || !password)
    throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (environment variables) before running.");
  if (password.length < 12) throw new Error("ADMIN_PASSWORD must be at least 12 characters.");
  const prisma = new PrismaClient();
  try {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) throw new Error("A user with that email already exists.");
    const u = await prisma.user.create({
      data: {
        name,
        email,
        role: "ADMIN",
        accountStatus: "ACTIVE",
        emailVerifiedAt: new Date(),
        passwordHash: await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 }),
      },
    });
    await prisma.auditLog.create({
      data: { action: "ADMIN_BOOTSTRAPPED", entityType: "User", entityId: u.id, actorUserId: null },
    });
    console.log(`Admin created: ${email}`);
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
