const DEFAULT_INTERVAL_SECONDS = 60;
const MIN_INTERVAL_SECONDS = 15;
const MAX_INTERVAL_SECONDS = 3600;

export function parseReconcileIntervalMs(
  env: Readonly<Record<string, string | undefined>>,
): number {
  const raw = env.NOVO_RECONCILE_INTERVAL_SECONDS?.trim();
  if (!raw) {
    return DEFAULT_INTERVAL_SECONDS * 1000;
  }
  if (!/^\d+$/.test(raw)) {
    throw new Error("Invalid NOVO_RECONCILE_INTERVAL_SECONDS value");
  }
  const seconds = Number(raw);
  if (
    !Number.isSafeInteger(seconds) ||
    seconds < MIN_INTERVAL_SECONDS ||
    seconds > MAX_INTERVAL_SECONDS
  ) {
    throw new Error(
      "NOVO_RECONCILE_INTERVAL_SECONDS must be between 15 and 3600",
    );
  }
  return seconds * 1000;
}

export async function watchReconcile(
  cycle: () => Promise<void>,
  intervalMs: number,
  signal: AbortSignal,
): Promise<void> {
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0) {
    throw new Error("Invalid reconciliation interval");
  }
  while (!signal.aborted) {
    const nextRunAt = Date.now() + intervalMs;
    try {
      await cycle();
    } catch {
      console.error(
        JSON.stringify({
          error: "Reconciliation pass failed; retrying on next interval.",
        }),
      );
    }
    if (signal.aborted) return;
    await new Promise<void>((resolve) => {
      function finish() {
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolve();
      }
      const timer = setTimeout(finish, Math.max(0, nextRunAt - Date.now()));
      signal.addEventListener("abort", finish, { once: true });
    });
  }
}
