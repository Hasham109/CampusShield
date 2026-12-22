/* Starts a real PostgreSQL (embedded binaries, no Docker/admin rights needed) for local development.
   Usage: npm run db:dev   (leave it running in its own terminal) */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

const dir = path.join(process.cwd(), ".pgdata");
const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: "campusshield",
  password: "campusshield_dev",
  port: 5433,
  persistent: true,
});

async function main() {
  if (!existsSync(path.join(dir, "PG_VERSION"))) await pg.initialise();
  await pg.start();
  try {
    await pg.createDatabase("campusshield");
  } catch {
    /* already exists */
  }
  console.log("PostgreSQL ready on localhost:5433 (db: campusshield). Press Ctrl+C to stop.");
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  setInterval(() => {}, 1 << 30);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
