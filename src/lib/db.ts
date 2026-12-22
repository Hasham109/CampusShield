import { PrismaClient } from "@prisma/client";
import { withAccelerate } from "@prisma/extension-accelerate";

function createPrisma(): PrismaClient {
  const url =
    process.env.DATABASE_URL ||
    process.env.PRISMA_DATABASE_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL;
  if (url && !process.env.DATABASE_URL) {
    process.env.DATABASE_URL = url;
  }
  const client = new PrismaClient();
  // Prisma Postgres / Accelerate URLs (prisma:// or prisma+postgres://) require the Accelerate extension.
  if (url && (url.startsWith("prisma://") || url.startsWith("prisma+postgres://"))) {
    return client.$extends(withAccelerate()) as unknown as PrismaClient;
  }
  return client;
}

const g = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = g.prisma ?? createPrisma();
if (process.env.NODE_ENV !== "production") g.prisma = prisma;

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
