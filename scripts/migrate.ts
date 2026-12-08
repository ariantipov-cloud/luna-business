import { createSqlPool, databaseUrlFromEnvironment } from "../src/database.ts";
import { runMigrations } from "../src/migrations.ts";

const direction = process.argv[2];
if (direction !== "up" && direction !== "down") {
  process.stderr.write("Usage: pnpm db:migrate | pnpm db:rollback\n");
  process.exitCode = 2;
} else {
  const connectionString = databaseUrlFromEnvironment();
  if (connectionString === undefined) {
    process.stderr.write("Set DATABASE_URL in the private process environment.\n");
    process.exitCode = 1;
  } else {
    const pool = createSqlPool(connectionString);
    try {
      const versions = await runMigrations(pool, direction);
      process.stdout.write(versions.length === 0
        ? `No migrations ${direction === "up" ? "to apply" : "to roll back"}.\n`
        : `${direction === "up" ? "Applied" : "Rolled back"}: ${versions.join(", " )}\n`);
    } catch {
      process.stderr.write("Database migration failed. Check the database and migration state.\n");
      process.exitCode = 1;
    } finally {
      await pool.end();
    }
  }
}
