import { env } from "node:process";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const password = env.NOVO_LOCAL_DB_PASSWORD;
if (!password) {
  throw new Error("Set NOVO_LOCAL_DB_PASSWORD for local PostgreSQL");
}

const client = postgres({
  host: "127.0.0.1",
  port: 55432,
  database: "novo",
  username: "novo",
  password,
  max: 1,
  connect_timeout: 3,
});

try {
  const db = drizzle(client);
  const [result] = await db.execute(sql`select 1 as ready`);
  if (result?.ready !== 1) throw new Error("Unexpected PostgreSQL response");
  console.log("Local PostgreSQL ready");
} finally {
  await client.end({ timeout: 2 });
}
