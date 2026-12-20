import { createDatabaseClient } from "@novo/database/connection";
import { inspectRetention } from "./retention.ts";
import { runMonitor, settings, watch } from "./monitor.ts";

const config = settings(process.env);
const db = createDatabaseClient(process.env, {
  schema: "novo_monitor",
  max: 1,
  connectTimeout: 5,
  statementTimeoutMs: 30_000,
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
