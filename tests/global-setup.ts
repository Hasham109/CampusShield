import EmbeddedPostgres from "embedded-postgres";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Spins up a throwaway real PostgreSQL, applies the committed migrations, tears down afterwards. */
export default async function setup() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "campusshield-pg-"));
  const port = 54329;
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: "test", password: "test", port, persistent: false });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("campusshield_test");
  const url = `postgresql://test:test@localhost:${port}/campusshield_test`;
  process.env.DATABASE_URL = url;
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  return async () => {
    await pg.stop();
    rmSync(dir, { recursive: true, force: true });
  };
}
