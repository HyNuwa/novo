import { directCheckoutStore } from "@novo/database/direct";
import { reconciliationStore } from "@novo/database/reconciliation";
import { rpc } from "@stellar/stellar-sdk";
import postgres from "postgres";
import { reconcileDirectSettlement } from "./reconcile.ts";

const password = process.env.NOVO_LOCAL_DB_PASSWORD;
if (!password) {
  throw new Error("Set NOVO_LOCAL_DB_PASSWORD for local PostgreSQL");
}
const schema = process.env.NOVO_DB_SCHEMA ?? "public";
if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) {
  throw new Error("Invalid workspace schema");
}

const db = postgres({
  host: "127.0.0.1",
  port: 55432,
  database: "novo",
  username: "novo",
  password,
  connection: {
    options: `-c search_path=${schema} -c statement_timeout=30000`,
  },
  max: 2,
  connect_timeout: 3,
});

try {
  const server = new rpc.Server("https://soroban-testnet.stellar.org", {
    timeout: 15_000,
  });
  const summary = await reconcileDirectSettlement(server, {
    reconciliation: reconciliationStore(db),
    direct: directCheckoutStore(db),
  });
  if (process.env.NOVO_PROTECTED_CHECKOUT_ENABLED === "true") {
    const { reconcileEscrow } = await import("./escrow-reconcile.ts");
    const escrow = await reconcileEscrow(server, db);
    console.log(JSON.stringify({ ...summary, escrow }));
    if (escrow.gaps > 0) process.exitCode = 1;
  } else {
    console.log(JSON.stringify(summary));
  }
} catch {
  console.error(
    "Reconciliation failed. Verify PostgreSQL schemas, Stellar RPC and deployment pins.",
  );
  process.exitCode = 1;
} finally {
  await db.end({ timeout: 5 });
}
