/* Deterministic DEMO data with clearly fake people. Refuses to run in production. */
import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed in production.");
  process.exit(1);
}
const prisma = new PrismaClient();

async function main() {
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 10) throw new Error("Set SEED_PASSWORD (min 10 chars) in .env for local seeding");
  const domain = (process.env.UNIVERSITY_EMAIL_DOMAINS ?? "university.example.test").split(",")[0].trim();
  const passwordHash = await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const mk = (name: string, local: string, role: "ADMIN" | "WARDEN" | "STUDENT", extra: Record<string, string> = {}) =>
    prisma.user.upsert({
      where: { email: `${local}@${domain}` },
      update: {},
      create: {
        name,
        email: `${local}@${domain}`,
        role,
        passwordHash,
        accountStatus: "ACTIVE",
        emailVerifiedAt: new Date(),
        ...extra,
      },
    });
  const admin = await mk("Demo Admin", "admin", "ADMIN");
  const w1 = await mk("Demo Warden One", "warden1", "WARDEN", { hostel: "Block A" });
  const w2 = await mk("Demo Warden Two", "warden2", "WARDEN", { hostel: "Block B" });
  const s1 = await mk("Demo Student One", "student1", "STUDENT", {
    rollNumber: "DEMO-001",
    hostel: "Block A",
    department: "Computer Science",
  });
  const s2 = await mk("Demo Student Two", "student2", "STUDENT", {
    rollNumber: "DEMO-002",
    hostel: "Block A",
    department: "Physics",
  });
  const s3 = await mk("Demo Student Three", "student3", "STUDENT", {
    rollNumber: "DEMO-003",
    hostel: "Block B",
    department: "Mathematics",
  });

  const names = ["Hostel", "Mess", "Maintenance", "Academic", "Wi-Fi", "Other"];
  const cat: Record<string, string> = {};
  for (const n of names)
    cat[n] = (await prisma.category.upsert({ where: { name: n }, update: {}, create: { name: n } })).id;

  if ((await prisma.complaint.count()) > 0) {
    console.log("Complaints already exist; users/categories ensured, skipping demo complaints.");
    return;
  }
  const day = 86_400_000;
  const ago = (d: number) => new Date(Date.now() - d * day);

  async function complaint(o: {
    tracking: string;
    student: string;
    category: string;
    title: string;
    description: string;
    anonymous?: boolean;
    created: Date;
    warden?: string;
    status: "PENDING" | "IN_PROGRESS" | "RESOLVED";
    feedback?: { rating: number; comment: string };
  }) {
    const resolved = o.status === "RESOLVED";
    const c = await prisma.complaint.create({
      data: {
        trackingId: o.tracking,
        categoryId: cat[o.category],
        title: o.title,
        description: o.description,
        isAnonymous: !!o.anonymous,
        status: o.status,
        currentWardenId: o.warden,
        createdAt: o.created,
        resolvedAt: resolved ? ago(1) : null,
        firstResolvedAt: resolved ? ago(1) : null,
        closedAt: o.feedback ? ago(1) : null,
      },
    });
    await prisma.complaintOwner.create({ data: { complaintId: c.id, studentId: o.student } });
    await prisma.complaintStatusHistory.create({
      data: {
        complaintId: c.id,
        oldStatus: null,
        newStatus: "PENDING",
        remark: "Complaint submitted",
        changedByUserId: o.student,
        changedAt: o.created,
      },
    });
    if (o.warden) {
      await prisma.complaintAssignment.create({
        data: {
          complaintId: c.id,
          wardenId: o.warden,
          assignedByAdminId: admin.id,
          assignedAt: new Date(o.created.getTime() + 3_600_000),
        },
      });
    }
    if (o.status !== "PENDING") {
      await prisma.complaintStatusHistory.create({
        data: {
          complaintId: c.id,
          oldStatus: "PENDING",
          newStatus: "IN_PROGRESS",
          remark: "We are looking into this.",
          changedByUserId: o.warden!,
          changedAt: new Date(o.created.getTime() + 2 * day),
        },
      });
    }
    if (resolved) {
      await prisma.complaintStatusHistory.create({
        data: {
          complaintId: c.id,
          oldStatus: "IN_PROGRESS",
          newStatus: "RESOLVED",
          remark: "Issue fixed.",
          changedByUserId: o.warden!,
          changedAt: ago(1),
        },
      });
    }
    if (o.feedback)
      await prisma.feedback.create({
        data: { complaintId: c.id, cycle: 1, rating: o.feedback.rating, comment: o.feedback.comment },
      });
  }
  await complaint({
    tracking: "CS-DEMO000001",
    student: s1.id,
    category: "Mess",
    title: "Cold food served at dinner",
    description: "Dinner has been served cold for the past week in the main mess hall.",
    created: ago(1),
    status: "PENDING",
  });
  await complaint({
    tracking: "CS-DEMO000002",
    student: s1.id,
    category: "Wi-Fi",
    title: "Wi-Fi drops every evening",
    description: "The Wi-Fi in Block A disconnects between 8 and 10 pm almost every day.",
    created: ago(6),
    warden: w1.id,
    status: "IN_PROGRESS",
  });
  await complaint({
    tracking: "CS-DEMO000003",
    student: s2.id,
    category: "Maintenance",
    title: "Broken ceiling fan in room 12",
    description: "The ceiling fan in room 12 stopped working and makes a loud noise.",
    created: ago(9),
    warden: w1.id,
    status: "RESOLVED",
    feedback: { rating: 4, comment: "Fixed quickly, thanks." },
  });
  await complaint({
    tracking: "CS-DEMO000004",
    student: s3.id,
    category: "Hostel",
    title: "Safety concern near the back gate",
    description: "A sensitive issue about the back gate area at night that I would rather report anonymously.",
    anonymous: true,
    created: ago(4),
    warden: w2.id,
    status: "IN_PROGRESS",
  });
  console.log(
    `Seeded. Sign in as admin@${domain}, warden1@${domain}, student1@${domain} with SEED_PASSWORD. OTP emails appear at /dev/mail.`,
  );
}
main().finally(() => prisma.$disconnect());
