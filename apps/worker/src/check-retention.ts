import postgres from "postgres";
import { inspectRetention } from "./retention.ts";
import { runMonitor, settings, watch } from "./monitor.ts";

const config = settings(process.env);
const password = process.env.NOVO_LOCAL_DB_PASSWORD;
if (!password) throw Error("Set NOVO_LOCAL_DB_PASSWORD for local PostgreSQL");
const db = postgres({
  host: "127.0.0.1",
  port: 55432,
  database: "novo",
  username: "novo",
  password,
  connection: {
    options: "-c search_path=novo_monitor -c statement_timeout=30000",
  },
  max: 1,
  connect_timeout: 3,
});
try {
  const cycle = () =>
    runMonitor(db, config, (lastId) => inspectRetention(undefined, lastId));
  if (process.argv.length === 3 && process.argv[2] === "--watch") {
    const stop = new AbortController();
    process.once("SIGTERM", () => stop.abort());
    process.once("SIGINT", () => stop.abort());
    await watch(cycle, stop.signal);
  } else if (process.argv.length === 2) await cycle();
  else throw Error("Unexpected option");
} catch {
  // Never print request URLs: Telegram and Healthchecks include secrets in paths.
  console.error(
    "Retention check failed. Verify PostgreSQL, Stellar RPC and notification delivery.",
  );
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 5 });
}
