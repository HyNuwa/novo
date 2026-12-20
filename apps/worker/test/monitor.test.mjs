import { test, expect, vi, describe, beforeAll } from "vitest";
import { readFile } from "node:fs/promises";
import { testStore } from "../../../packages/database/test/fixture.mjs";
import { watch, runMonitor, settings } from "../src/monitor.ts";

test("checks immediately and every six hours even after a failed cycle", async () => {
  vi.useFakeTimers();
  try {
    const cycle = vi
      .fn()
      .mockRejectedValueOnce(Error("offline"))
      .mockResolvedValue(undefined);
    const stop = new AbortController();
    const pending = watch(cycle, stop.signal);
    await vi.advanceTimersByTimeAsync(6 * 3600000 - 1);
    expect(cycle).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(cycle).toHaveBeenCalledTimes(2);
    stop.abort();
    await pending;
  } finally {
    vi.useRealTimers();
  }
});

const env = {
  NOVO_TELEGRAM_TOKEN: "123:fake",
  NOVO_TELEGRAM_CHAT_ID: "-123",
  NOVO_HEALTHCHECKS_ID: "11111111-1111-1111-1111-111111111111",
};
const config = settings(env);
const ping = "https://hc-ping.com/" + env.NOVO_HEALTHCHECKS_ID;

test("rejects injected notification destinations", () => {
  expect(() =>
    settings({ ...env, NOVO_HEALTHCHECKS_ID: "https://example.org" }),
  ).toThrow();
});

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)("monitor cycle", () => {
  const { pg } = testStore();
  beforeAll(async () => {
    await pg.unsafe(
      await readFile(new URL("../monitor.sql", import.meta.url), "utf8"),
    );
  });
  test("signals successful scans, alerts once and fails closed on delivery or RPC errors", async () => {
    const calls = [];
    const http = vi.fn(async (url, options) => {
      calls.push([url, options.body]);
      return Response.json({ ok: true });
    });
    const scan = async () => ({
      ledger: 123,
      lastId: 1,
      remaining: {},
      issues: { code: "low" },
    });
    const run = (reader) => runMonitor(pg, config, reader, http);
    await run(scan);
    await run(scan);
    expect(calls.map((c) => c[0])).toEqual([
      "https://api.telegram.org/bot123:fake/sendMessage",
      ping,
      ping,
    ]);
    expect(JSON.parse(calls[0][1])).toEqual({
      chat_id: "-123",
      text: "Novo Testnet\ncode: low",
    });
    http.mockResolvedValueOnce(Response.json({ ok: false }));
    await expect(
      run(async () => {
        throw Error("RPC failure");
      }),
    ).rejects.toThrow();
    expect(calls.at(-1)[0]).toBe(ping + "/fail");
    await expect(
      run(async () => {
        throw Error("RPC failure");
      }),
    ).rejects.toThrow();
    expect(JSON.parse(calls.at(-2)[1]).text).toContain("rpc: unavailable");
    expect(calls.at(-1)[0]).toBe(ping + "/fail");
    http.mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(
      run(async () => ({
        ...(await scan()),
        issues: { code: "low", rpc: "unavailable" },
      })),
    ).rejects.toThrow();
  });
});
