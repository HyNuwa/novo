import type { Sql } from "postgres";
import type { Report } from "./retention.ts";

function transitions(previous: Report["issues"], current: Report["issues"]) {
  const names = new Set([...Object.keys(previous), ...Object.keys(current)]);
  return [...names]
    .sort()
    .filter((name) => previous[name] !== current[name])
    .map((name) => name + ": " + (current[name] ?? "recovered"));
}

// Serialize scans, including the RPC snapshot, so older reads cannot close newer incidents.
export async function observe(
  db: Sql,
  scan: (lastId: number) => Promise<Report>,
) {
  return db.begin(async (sql) => {
    const [lock] =
      await sql`select pg_try_advisory_xact_lock(638021,1) as acquired`;
    if (!lock?.acquired) throw Error("Another scan is running");
    const [row] = await sql<
      { report: Report }[]
    >`select report from settlement_checks order by id desc limit 1`;
    const prior = row?.report;
    const lastId = prior?.lastId ?? 1;
    const previous = prior?.issues ?? {};
    let report: Report;
    try {
      report = await scan(lastId);
    } catch {
      report = {
        ledger: 0,
        lastId,
        remaining: {},
        issues: { ...previous, rpc: "unavailable" },
      };
    }
    const [check] =
      await sql`insert into settlement_checks(report) values(${JSON.stringify(report)}::jsonb) returning id`;
    const changes = transitions(previous, report.issues);
    // Keep each message below Telegram's text limit.
    for (let i = 0; i < changes.length; i += 80) {
      const message = changes.slice(i, i + 80).join("\n");
      await sql`insert into settlement_notifications(check_id,message) values(${check!.id},${message})`;
    }
    return report;
  });
}

export async function deliver(
  db: Sql,
  send: (message: string) => Promise<void>,
) {
  // Lock the oldest pending message until acknowledged. Never skip ahead to a recovery.
  while (
    await db.begin(async (sql) => {
      const [row] =
        await sql`select id,message from settlement_notifications where sent_at is null order by id limit 1 for update`;
      if (!row) return false;
      await send(row.message);
      await sql`update settlement_notifications set sent_at=clock_timestamp() where id=${row.id}`;
      return true;
    })
  )
    continue;
}
