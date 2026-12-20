import {
  createDatabaseClient,
  parseDatabaseConfig,
} from "@novo/database/connection";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";

const config = parseDatabaseConfig(process.env);
const client = createDatabaseClient(process.env, {
  max: 1,
  connectTimeout: 3,
});

try {
  const db = drizzle(client);
  const [result] = await db.execute(sql`select 1 as ready`);
  if (result?.ready !== 1) throw new Error("Unexpected PostgreSQL response");
  console.log(
    config.kind === "local" ? "Local PostgreSQL ready" : "PostgreSQL ready",
  );
} finally {
  await client.end({ timeout: 2 });
}
