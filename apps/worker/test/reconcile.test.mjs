import { describe, expect, test, vi } from "vitest";
import {
  Address,
  Contract,
  Keypair,
  Networks,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { testStore } from "../../../packages/database/test/fixture.mjs";
import {
  TESTNET_RECONCILE_PIN,
  reconcileDirectSettlement,
} from "../src/reconcile.ts";

const creator = Keypair.random().publicKey();
const collaborator = Keypair.random().publicKey();
const payer = Keypair.random().publicKey();

function instanceEntry(lastId, wasmDigest = TESTNET_RECONCILE_PIN.wasmDigest) {
  const key = new Contract(TESTNET_RECONCILE_PIN.contractId).getFootprint();
  const storage = [
    new xdr.ScMapEntry({
      key: nativeToScVal("Asset", { type: "symbol" }),
      val: new Address(TESTNET_RECONCILE_PIN.usdcSac).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("LastId", { type: "symbol" }),
      val: nativeToScVal(lastId, { type: "u64" }),
    }),
  ];
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Contract(TESTNET_RECONCILE_PIN.contractId)
        .address()
        .toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvContractInstance(
        new xdr.ScContractInstance({
          executable: xdr.ContractExecutable.contractExecutableWasm(
            new xdr.Hash(Buffer.from(wasmDigest, "hex")),
          ),
          storage,
        }),
      ),
    }),
  );
  return { key, val, liveUntilLedgerSeq: 6462745 };
}

function sacEntry() {
  const key = new Contract(TESTNET_RECONCILE_PIN.usdcSac).getFootprint();
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Contract(TESTNET_RECONCILE_PIN.usdcSac)
        .address()
        .toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvContractInstance(
        new xdr.ScContractInstance({
          executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
          storage: [],
        }),
      ),
    }),
  );
  return { key, val, liveUntilLedgerSeq: 9281229 };
}

function linkEntry(id, stateVal, expires = 5_000n) {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Contract(TESTNET_RECONCILE_PIN.contractId)
        .address()
        .toScAddress(),
      key: nativeToScVal(id, { type: "u64" }),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Contract(TESTNET_RECONCILE_PIN.contractId)
        .address()
        .toScAddress(),
      key: nativeToScVal(id, { type: "u64" }),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("state", { type: "symbol" }),
          val: stateVal,
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("terms", { type: "symbol" }),
          val: xdr.ScVal.scvMap([
            new xdr.ScMapEntry({
              key: nativeToScVal("asset", { type: "symbol" }),
              val: new Address(TESTNET_RECONCILE_PIN.usdcSac).toScVal(),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("base", { type: "symbol" }),
              val: nativeToScVal(100_000_000n, { type: "i128" }),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("creator", { type: "symbol" }),
              val: new Address(creator).toScVal(),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("early", { type: "symbol" }),
              val: xdr.ScVal.scvVec([
                nativeToScVal("None", { type: "symbol" }),
              ]),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("expires", { type: "symbol" }),
              val: nativeToScVal(expires, { type: "u64" }),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("recipients", { type: "symbol" }),
              val: xdr.ScVal.scvVec([
                xdr.ScVal.scvVec([
                  new Address(creator).toScVal(),
                  nativeToScVal(7000, { type: "u32" }),
                ]),
                xdr.ScVal.scvVec([
                  new Address(collaborator).toScVal(),
                  nativeToScVal(3000, { type: "u32" }),
                ]),
              ]),
            }),
          ]),
        }),
      ]),
    }),
  );
  return { key, val, liveUntilLedgerSeq: 6462900 };
}

function paidState(price = 90_000_000n) {
  return xdr.ScVal.scvVec([
    nativeToScVal("Paid", { type: "symbol" }),
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: nativeToScVal("at", { type: "symbol" }),
        val: nativeToScVal(1_800n, { type: "u64" }),
      }),
      new xdr.ScMapEntry({
        key: nativeToScVal("credits", { type: "symbol" }),
        val: xdr.ScVal.scvVec([
          nativeToScVal(63_000_000n, { type: "i128" }),
          nativeToScVal(27_000_000n, { type: "i128" }),
        ]),
      }),
      new xdr.ScMapEntry({
        key: nativeToScVal("payer", { type: "symbol" }),
        val: new Address(payer).toScVal(),
      }),
      new xdr.ScMapEntry({
        key: nativeToScVal("price", { type: "symbol" }),
        val: nativeToScVal(price, { type: "i128" }),
      }),
    ]),
  ]);
}

function makeRpc({
  lastId,
  links,
  latestLedger = 6344500,
  oldestLedger = 6223000,
  closeTime = 3_000n,
  wasmDigest = TESTNET_RECONCILE_PIN.wasmDigest,
  txMap = {},
}) {
  const byKey = new Map(
    [instanceEntry(lastId, wasmDigest), sacEntry(), ...links].map((e) => [
      e.key.toXDR("base64"),
      e,
    ]),
  );
  return {
    getNetwork: vi.fn(async () => ({ passphrase: Networks.TESTNET })),
    getHealth: vi.fn(async () => ({
      status: "healthy",
      latestLedger,
      latestLedgerCloseTime: closeTime.toString(),
      oldestLedger,
      ledgerRetentionWindow: 120960,
    })),
    getLedgerEntries: vi.fn(async (...keys) => ({
      latestLedger,
      entries: keys.map((k) => byKey.get(k.toXDR("base64"))).filter(Boolean),
    })),
    getTransaction: vi.fn(
      async (hash) => txMap[hash] ?? { status: "NOT_FOUND" },
    ),
  };
}

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "Testnet reconciliation worker",
  () => {
    const { direct, reconciliation, pg } = testStore();
    const { network, contractId } = TESTNET_RECONCILE_PIN;

    test("rebuilds settlements, resolves pending attempts, and is idempotent on replay", async () => {
      const okHash = "1".repeat(64);
      const failHash = "2".repeat(64);
      const pendingHash = "3".repeat(64);
      await direct.recordPendingAttempt({
        network,
        contractId,
        onChainId: 1n,
        txHash: okHash,
        payer,
        authorizedPrice: "90000000",
      });
      await direct.recordPendingAttempt({
        network,
        contractId,
        onChainId: 2n,
        txHash: failHash,
        payer,
        authorizedPrice: "100000000",
      });
      await direct.recordPendingAttempt({
        network,
        contractId,
        onChainId: 2n,
        txHash: pendingHash,
        payer: Keypair.random().publicKey(),
        authorizedPrice: "100000000",
      });

      const rpc = makeRpc({
        lastId: 4n,
        closeTime: 3_000n,
        links: [
          linkEntry(1n, paidState(90_000_000n), 5_000n),
          linkEntry(
            2n,
            xdr.ScVal.scvVec([nativeToScVal("Open", { type: "symbol" })]),
            5_000n,
          ),
          linkEntry(
            3n,
            xdr.ScVal.scvVec([nativeToScVal("Cancelled", { type: "symbol" })]),
            5_000n,
          ),
          linkEntry(
            4n,
            xdr.ScVal.scvVec([nativeToScVal("Open", { type: "symbol" })]),
            2_500n,
          ),
        ],
        txMap: {
          [okHash]: { status: "SUCCESS", ledger: 6344400 },
          [failHash]: { status: "FAILED" },
        },
      });

      const first = await reconcileDirectSettlement(rpc, {
        reconciliation,
        direct,
      });
      expect(first).toEqual({
        ledger: 6344500,
        scannedLinks: 4,
        transitions: 4,
        notificationsCreated: 4, // 2 for paid #1 + 1 cancelled #3 + 1 expired #4
        attemptsResolved: 2,
        retentionGap: false,
      });

      expect((await direct.getAttemptByHash(network, okHash))?.status).toBe(
        "confirmed",
      );
      expect((await direct.getAttemptByHash(network, failHash))?.status).toBe(
        "failed",
      );
      expect(
        (await direct.getAttemptByHash(network, pendingHash))?.status,
      ).toBe("pending");

      const [paidRow] =
        await pg`SELECT status, tx_hash, paid_price FROM verified_settlements WHERE on_chain_id = 1`;
      expect(paidRow).toMatchObject({
        status: "paid",
        tx_hash: okHash,
        paid_price: "90000000",
      });

      // Second run produces zero new transitions or notices.
      const second = await reconcileDirectSettlement(rpc, {
        reconciliation,
        direct,
      });
      expect(second.transitions).toBe(0);
      expect(second.notificationsCreated).toBe(0);
      expect(second.attemptsResolved).toBe(0);
    });

    test("flags retention gaps for old cursors and missing entries without inventing rows", async () => {
      const rpc = makeRpc({
        lastId: 5n,
        latestLedger: 6500000,
        oldestLedger: 6400000, // newer than saved cursor 6344500!
        links: [
          linkEntry(1n, paidState(90_000_000n), 5_000n),
          // link #5 intentionally missing
        ],
      });
      const summary = await reconcileDirectSettlement(rpc, {
        reconciliation,
        direct,
      });
      expect(summary.retentionGap).toBe(true);
      expect(summary.gapReason).toContain("predates RPC oldest ledger");
      expect(summary.gapReason).toContain("Missing on-chain link #5");
      expect(
        await pg`SELECT * FROM verified_settlements WHERE on_chain_id = 5`,
      ).toHaveLength(0);
    });

    test("blocks writes when deployment pin does not match", async () => {
      const rpc = makeRpc({
        lastId: 1n,
        latestLedger: 6600000,
        wasmDigest: "0".repeat(64),
        links: [],
      });
      await expect(
        reconcileDirectSettlement(rpc, { reconciliation, direct }),
      ).rejects.toThrow("Deployment pin mismatch");
    });
  },
);
