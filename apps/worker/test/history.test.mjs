import { beforeAll, describe, expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { testStore } from "../../../packages/database/test/fixture.mjs";
import { observe, deliver } from "../src/history.ts";

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)("monitor history", () => {
  const { pg } = testStore();
  beforeAll(async () => {
    await pg.unsafe(
      await readFile(new URL("../monitor.sql", import.meta.url), "utf8"),
    );
  });
  test("rejects an overlapping scan of the same history", async () => {
    await pg.begin(async (sql) => {
      await sql`lock table settlement_checks in share update exclusive mode`;
      await expect(observe(pg, async () => {})).rejects.toMatchObject({
        code: "55P03",
      });
    });
  });
  test("deduplicates incidents, preserves unresolved issues across outages and retries pending messages", async () => {
    const report = {
      ledger: 123,
      lastId: 2,
      remaining: { code: 5 },
      issues: { code: "low" },
    };
    await observe(pg, async () => report);
    await observe(pg, async (last) => {
      expect(last).toBe(2);
      return report;
    });
    const failed = await observe(pg, async () => {
      throw Error("offline");
    });
    expect(failed.issues).toEqual({ code: "low", rpc: "unavailable" });
    await expect(
      deliver(pg, async () => {
        throw Error("down");
      }),
    ).rejects.toThrow("down");
    await observe(pg, async () => ({ ...report, issues: {} }));
    const messages = [];
    await deliver(pg, async (message) => messages.push(message));
    await deliver(pg, async (message) => messages.push(message));
    expect(messages).toEqual([
      "code: low",
      "rpc: unavailable",
      "code: recovered\nrpc: recovered",
    ]);
    expect(await pg`select * from settlement_checks`).toHaveLength(4);
  });
});
