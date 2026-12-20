import { describe, expect, it, vi } from "vitest";
import {
  parseReconcileIntervalMs,
  watchReconcile,
} from "../src/reconcile-schedule.ts";

describe("parseReconcileIntervalMs", () => {
  it("defaults to 60 seconds and accepts valid integer bounds", () => {
    expect(parseReconcileIntervalMs({})).toBe(60_000);
    expect(
      parseReconcileIntervalMs({ NOVO_RECONCILE_INTERVAL_SECONDS: "15" }),
    ).toBe(15_000);
    expect(
      parseReconcileIntervalMs({ NOVO_RECONCILE_INTERVAL_SECONDS: "3600" }),
    ).toBe(3_600_000);
  });

  it("rejects out-of-range or non-integer values", () => {
    expect(() =>
      parseReconcileIntervalMs({ NOVO_RECONCILE_INTERVAL_SECONDS: "14" }),
    ).toThrow("between 15 and 3600");
    expect(() =>
      parseReconcileIntervalMs({ NOVO_RECONCILE_INTERVAL_SECONDS: "3601" }),
    ).toThrow("between 15 and 3600");
    expect(() =>
      parseReconcileIntervalMs({ NOVO_RECONCILE_INTERVAL_SECONDS: "30.5" }),
    ).toThrow("Invalid NOVO_RECONCILE_INTERVAL_SECONDS value");
    expect(() =>
      parseReconcileIntervalMs({ NOVO_RECONCILE_INTERVAL_SECONDS: "abc" }),
    ).toThrow("Invalid NOVO_RECONCILE_INTERVAL_SECONDS value");
  });
});

describe("watchReconcile", () => {
  it("runs cycles without overlapping, survives transient errors, and stops on abort", async () => {
    const controller = new AbortController();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let calls = 0;

    try {
      await watchReconcile(
        async () => {
          calls += 1;
          if (calls === 1) {
            throw new Error("transient rpc failure");
          }
          controller.abort();
        },
        10,
        controller.signal,
      );
      expect(calls).toBe(2);
      expect(errorSpy).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
