import { createDatabaseClient } from "@novo/database/connection";
import { directCheckoutStore } from "@novo/database/direct";
import { reconciliationStore } from "@novo/database/reconciliation";
import { rpc } from "@stellar/stellar-sdk";
import {
  getActiveReconcilePin,
  reconcileDirectSettlement,
} from "./reconcile.ts";
import {
  parseReconcileIntervalMs,
  watchReconcile,
} from "./reconcile-schedule.ts";

const args = process.argv.slice(2);
const watchMode = args.length === 1 && args[0] === "--watch";
if (args.length > 0 && !watchMode) {
  throw new Error("Unexpected option");
}

const intervalMs = watchMode ? parseReconcileIntervalMs(process.env) : 0;
const pin = getActiveReconcilePin(process.env);

const db = createDatabaseClient(process.env, {
  max: 2,
  connectTimeout: 5,
  statementTimeoutMs: 30_000,
});

const server = new rpc.Server(pin.rpcUrl, {
  timeout: 15_000,
});

async function runPass(): Promise<number> {
  const summary = await reconcileDirectSettlement(
    server,
    {
      reconciliation: reconciliationStore(db),
      direct: directCheckoutStore(db),
    },
    pin,
  );
  if (process.env.NOVO_PROTECTED_CHECKOUT_ENABLED === "true") {
    const { reconcileEscrow } = await import("./escrow-reconcile.ts");
    const escrow = await reconcileEscrow(server, db);
    console.log(JSON.stringify({ ...summary, escrow }));
    return escrow.gaps;
  }
  console.log(JSON.stringify(summary));
  return 0;
}

try {
  if (watchMode) {
    const stop = new AbortController();
    process.once("SIGTERM", () => stop.abort());
    process.once("SIGINT", () => stop.abort());
    await watchReconcile(
      async () => {
        await runPass();
      },
      intervalMs,
      stop.signal,
    );
  } else {
    const gaps = await runPass();
    if (gaps > 0) process.exitCode = 1;
  }
} catch {
  console.error(
    "Reconciliation failed. Verify PostgreSQL schemas, Stellar RPC and deployment pins.",
  );
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 5 });
}
