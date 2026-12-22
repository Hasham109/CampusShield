import { execSync } from "node:child_process";

function run(cmd, envOverride = process.env) {
  console.log(`> ${cmd}`);
  execSync(cmd, { stdio: "inherit", env: envOverride });
}

run("npx prisma generate");

// Prefer a direct postgres:// or postgresql:// connection for migrations if Accelerate URL is in DATABASE_URL.
const directUrl =
  process.env.DIRECT_URL ||
  process.env.POSTGRES_URL ||
  process.env.DATABASE_URL ||
  process.env.PRISMA_DATABASE_URL ||
  process.env.POSTGRES_PRISMA_URL;

if (directUrl && !directUrl.includes("localhost:5432/placeholder")) {
  run("npx prisma migrate deploy", { ...process.env, DATABASE_URL: directUrl });
} else {
  console.warn("Skipping prisma migrate deploy: no non-placeholder database URL found at build time.");
}

run("npx next build");
