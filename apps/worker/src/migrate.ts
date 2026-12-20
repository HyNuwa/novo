import {
  createDatabaseClient,
  parseDatabaseConfig,
} from "@novo/database/connection";
import { runMigrations } from "./migrate-lib.ts";

const config = parseDatabaseConfig(process.env);
const db = createDatabaseClient(process.env, {
  max: 1,
  connectTimeout: 10,
  statementTimeoutMs: 60_000,
});

try {
  const result = await runMigrations(db, { schema: config.schema });
  console.log(JSON.stringify(result));
} catch (error) {
  const message =
    error instanceof Error &&
    (error.message.startsWith("Migration checksum mismatch") ||
      error.message === "Invalid workspace schema")
      ? error.message
      : "Database migration failed. Verify DATABASE_URL, schema permissions, and SQL files.";
  console.error(message);
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 5 });
}
