import type { Sql } from "postgres";
import { observe, deliver } from "./history.ts";

export function settings(env: NodeJS.ProcessEnv) {
  const {
    NOVO_TELEGRAM_TOKEN: token,
    NOVO_TELEGRAM_CHAT_ID: chat,
    NOVO_HEALTHCHECKS_ID: id,
  } = env;
  if (
    !token ||
    !/^\d+:[\w-]+$/.test(token) ||
    !chat ||
    !/^-?\d+$/.test(chat) ||
    !id ||
    !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)
  )
    throw Error("Invalid monitor settings");
  return { token, chat, id };
}

export async function runMonitor(
  db: Sql,
  config: ReturnType<typeof settings>,
  scan: Parameters<typeof observe>[1],
  http = fetch,
) {
  const ping = "https://hc-ping.com/" + config.id;
  async function post(url: string, body?: string) {
    const response = await http(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      ...(body
        ? { body, headers: { "Content-Type": "application/json" } }
        : {}),
    });
    if (!response.ok) throw Error("Notification rejected");
    return response;
  }
  try {
    const report = await observe(db, scan);
    console.log(
      JSON.stringify({
        ledger: report.ledger,
        links: report.lastId,
        issues: report.issues,
      }),
    );
    await deliver(db, async (message) => {
      const response = await post(
        "https://api.telegram.org/bot" + config.token + "/sendMessage",
        JSON.stringify({
          chat_id: config.chat,
          text: "Novo Testnet\n" + message,
        }),
      );
      if ((await response.json()).ok !== true)
        throw Error("Telegram rejected alert");
    });
    if (report.issues.rpc) throw Error("Scan unavailable");
  } catch {
    await post(ping + "/fail").catch(() => {});
    throw Error("Monitor cycle failed");
  }
  await post(ping);
}

export async function watch(cycle: () => Promise<void>, signal: AbortSignal) {
  const interval = 6 * 60 * 60 * 1000;
  while (!signal.aborted) {
    const next = Date.now() + interval;
    try {
      await cycle();
    } catch {
      console.error("Retention check failed; retrying next cycle.");
    }
    if (signal.aborted) return;
    await new Promise<void>((resolve) => {
      function finish() {
        clearTimeout(timer);
        signal.removeEventListener("abort", finish);
        resolve();
      }
      const timer = setTimeout(finish, Math.max(0, next - Date.now()));
      signal.addEventListener("abort", finish, { once: true });
    });
  }
}
