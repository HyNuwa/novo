import { describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  SorobanDataBuilder,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { testStore } from "../../../packages/database/test/fixture.mjs";
import { directRoutes } from "../lib/direct-routes";
import { TESTNET_DIRECT_PIN } from "../lib/direct-settlement";

const origin = "https://novo.test";
const creator = Keypair.random().publicKey();
const collaborator = Keypair.random().publicKey();
const payerKp = Keypair.random();
const payer = payerKp.publicKey();

function contractInstanceEntry(wasmDigest = TESTNET_DIRECT_PIN.wasmDigest) {
  const key = new Contract(TESTNET_DIRECT_PIN.contractId).getFootprint();
  const storage = [
    new xdr.ScMapEntry({
      key: nativeToScVal("Asset", { type: "symbol" }),
      val: new Address(TESTNET_DIRECT_PIN.usdcSac).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("LastId", { type: "symbol" }),
      val: nativeToScVal(1n, { type: "u64" }),
    }),
  ];
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Contract(TESTNET_DIRECT_PIN.contractId)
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

function sacInstanceEntry() {
  const key = new Contract(TESTNET_DIRECT_PIN.usdcSac).getFootprint();
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Contract(TESTNET_DIRECT_PIN.usdcSac)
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

function linkEntry(
  id = 1n,
  state = xdr.ScVal.scvVec([nativeToScVal("Open", { type: "symbol" })]),
) {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Contract(TESTNET_DIRECT_PIN.contractId)
        .address()
        .toScAddress(),
      key: nativeToScVal(id, { type: "u64" }),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Contract(TESTNET_DIRECT_PIN.contractId)
        .address()
        .toScAddress(),
      key: nativeToScVal(id, { type: "u64" }),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("state", { type: "symbol" }),
          val: state,
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("terms", { type: "symbol" }),
          val: xdr.ScVal.scvMap([
            new xdr.ScMapEntry({
              key: nativeToScVal("asset", { type: "symbol" }),
              val: new Address(TESTNET_DIRECT_PIN.usdcSac).toScVal(),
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
                nativeToScVal("Early", { type: "symbol" }),
                nativeToScVal(90_000_000n, { type: "i128" }),
                nativeToScVal(2_000n, { type: "u64" }),
              ]),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("expires", { type: "symbol" }),
              val: nativeToScVal(5_000n, { type: "u64" }),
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

function makeRpc({
  ledgerTime = 1_500n,
  wasmDigest = TESTNET_DIRECT_PIN.wasmDigest,
  link = linkEntry(),
} = {}) {
  const byKey = new Map(
    [contractInstanceEntry(wasmDigest), sacInstanceEntry(), link].map((e) => [
      e.key.toXDR("base64"),
      e,
    ]),
  );
  const txData = new xdr.SorobanTransactionData({
    ext: xdr.ExtensionPoint.v0(),
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
      instructions: 100_000,
      diskReadBytes: 0,
      writeBytes: 0,
    }),
    resourceFee: xdr.Int64.fromString("150000"),
  });
  return {
    getNetwork: vi.fn(async () => ({ passphrase: Networks.TESTNET })),
    getLedgerEntries: vi.fn(async (...keys) => ({
      latestLedger: 6343850,
      entries: keys.map((k) => byKey.get(k.toXDR("base64"))).filter(Boolean),
    })),
    getLatestLedger: vi.fn(async () => ({ sequence: 6343850 })),
    getLedgers: vi.fn(async () => ({
      ledgers: [{ ledgerCloseTime: ledgerTime.toString() }],
    })),
    getAccount: vi.fn(async (pub) => new Account(pub, "1")),
    simulateTransaction: vi.fn(async () => ({
      id: "sim-1",
      latestLedger: 6343850,
      events: [],
      transactionData: new SorobanDataBuilder(txData.toXDR("base64")),
      minResourceFee: "150000",
      _parsed: true,
      result: { auth: [], retval: nativeToScVal(1n, { type: "u64" }) },
    })),
    sendTransaction: vi.fn(),
    pollTransaction: vi.fn(),
  };
}

function makeSignedPayXdr(
  price = 90_000_000n,
  target = TESTNET_DIRECT_PIN.contractId,
) {
  const tx = new TransactionBuilder(new Account(payer, "1"), {
    fee: "150100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      new Contract(target).call(
        "pay",
        nativeToScVal(1n, { type: "u64" }),
        new Address(payer).toScVal(),
        nativeToScVal(price, { type: "i128" }),
      ),
    )
    .setTimeout(300)
    .build();
  tx.sign(payerKp);
  const hash = Buffer.from(tx.hash()).toString("hex");
  return { signedXdr: tx.toXDR(), hash };
}

function req(path, method = "GET", body, extraHeaders = {}) {
  return new NextRequest(origin + path, {
    method,
    headers: {
      origin,
      "content-type": "application/json",
      ...extraHeaders,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "direct checkout API routes",
  () => {
    const { direct, pg } = testStore();

    test("guest GET exposes public terms only without owner or recipient labels", async () => {
      const [owner] = await pg`
        INSERT INTO workspace_accounts (network, address)
        VALUES (${TESTNET_DIRECT_PIN.network}, ${creator})
        RETURNING id
      `;
      await direct.saveLinkMetadata({
        network: TESTNET_DIRECT_PIN.network,
        contractId: TESTNET_DIRECT_PIN.contractId,
        onChainId: 1n,
        ownerId: owner.id,
        merchantName: "Studio Norte",
        title: "Brand Sprint",
        recipientLabels: {
          [creator]: "Private Ana",
          [collaborator]: "Private Leo",
        },
      });

      const api = directRoutes({ origin, rpc: makeRpc(), store: direct });
      const res = await api.get(req("/api/direct/1"), "1");
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toContain("no-store");
      const body = await res.json();
      expect(body.merchantName).toBe("Studio Norte");
      expect(body.title).toBe("Brand Sprint");
      expect(body.currentPrice).toBe("90000000");
      expect(body.novoFeeStroops).toBe("0");
      expect(body.ownerId).toBeUndefined();
      expect(body.recipientLabels).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain("Private Ana");
    });

    test("prepare separates fees, blocks stale prices and enforces same-origin", async () => {
      const api = directRoutes({ origin, rpc: makeRpc(), store: direct });
      const badOrigin = await api.prepare(
        req(
          "/api/direct/1/prepare",
          "POST",
          { payer, authorizedPrice: "90000000" },
          { origin: "https://evil.test" },
        ),
        "1",
      );
      expect(badOrigin.status).toBe(403);

      const ok = await api.prepare(
        req("/api/direct/1/prepare", "POST", {
          payer,
          authorizedPrice: "90000000",
        }),
        "1",
      );
      expect(ok.status).toBe(200);
      const body = await ok.json();
      expect(body.novoFeeStroops).toBe("0");
      expect(body.networkFeeStroops).toBe("150100");
      expect(body.xdr).toBeTruthy();

      const staleApi = directRoutes({
        origin,
        rpc: makeRpc({ ledgerTime: 2_000n }),
        store: direct,
      });
      const stale = await staleApi.prepare(
        req("/api/direct/1/prepare", "POST", {
          payer,
          authorizedPrice: "90000000",
        }),
        "1",
      );
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({
        code: "PRICE_CHANGED",
        currentPrice: "100000000",
      });
    });

    test("submit persists before broadcast, blocks competing retries while pending and reconciles", async () => {
      const rpc = makeRpc();
      const api = directRoutes({ origin, rpc, store: direct });
      const { signedXdr, hash } = makeSignedPayXdr();

      let sawPendingBeforeBroadcast = false;
      rpc.sendTransaction.mockImplementationOnce(async () => {
        const saved = await direct.getAttemptByHash(
          TESTNET_DIRECT_PIN.network,
          hash,
        );
        sawPendingBeforeBroadcast = saved?.status === "pending";
        return { status: "PENDING", hash };
      });
      rpc.pollTransaction.mockResolvedValueOnce({ status: "NOT_FOUND" });

      const submitRes = await api.submit(
        req("/api/direct/1/submit", "POST", {
          payer,
          authorizedPrice: "90000000",
          signedXdr,
        }),
        "1",
      );
      expect(submitRes.status).toBe(202);
      expect(sawPendingBeforeBroadcast).toBe(true);
      expect(await submitRes.json()).toEqual({
        status: "pending",
        txHash: hash,
      });

      // Competing prepare must be blocked while pending.
      const blockedPrepare = await api.prepare(
        req("/api/direct/1/prepare", "POST", {
          payer,
          authorizedPrice: "90000000",
        }),
        "1",
      );
      expect(blockedPrepare.status).toBe(409);
      expect(await blockedPrepare.json()).toMatchObject({
        code: "ATTEMPT_PENDING",
        txHash: hash,
      });

      // Reconciliation confirms and resolves the database record.
      rpc.pollTransaction.mockResolvedValueOnce({
        status: "SUCCESS",
        ledger: 6343999,
      });
      const statusRes = await api.status(
        req(`/api/direct/1/status?txHash=${hash}`),
        "1",
      );
      expect(statusRes.status).toBe(200);
      expect(await statusRes.json()).toEqual({
        status: "confirmed",
        txHash: hash,
        ledger: 6343999,
      });
    });

    test("rejects tampered envelopes and marks RPC ERROR failed so retries work", async () => {
      const retryKp = Keypair.random();
      const retryPayer = retryKp.publicKey();
      const rpc = makeRpc();
      const api = directRoutes({ origin, rpc, store: direct });

      const tampered = makeSignedPayXdr(
        90_000_000n,
        TESTNET_DIRECT_PIN.usdcSac,
      );
      const badRes = await api.submit(
        req("/api/direct/1/submit", "POST", {
          payer,
          authorizedPrice: "90000000",
          signedXdr: tampered.signedXdr,
        }),
        "1",
      );
      expect(badRes.status).toBe(400);
      expect(rpc.sendTransaction).not.toHaveBeenCalled();

      const tx = new TransactionBuilder(new Account(retryPayer, "1"), {
        fee: "150100",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          new Contract(TESTNET_DIRECT_PIN.contractId).call(
            "pay",
            nativeToScVal(1n, { type: "u64" }),
            new Address(retryPayer).toScVal(),
            nativeToScVal(90_000_000n, { type: "i128" }),
          ),
        )
        .setTimeout(300)
        .build();
      tx.sign(retryKp);
      rpc.sendTransaction.mockResolvedValueOnce({ status: "ERROR" });

      const failedRes = await api.submit(
        req("/api/direct/1/submit", "POST", {
          payer: retryPayer,
          authorizedPrice: "90000000",
          signedXdr: tx.toXDR(),
        }),
        "1",
      );
      expect(failedRes.status).toBe(422);
      expect((await failedRes.json()).status).toBe("failed");

      const retryPrepare = await api.prepare(
        req("/api/direct/1/prepare", "POST", {
          payer: retryPayer,
          authorizedPrice: "90000000",
        }),
        "1",
      );
      expect(retryPrepare.status).toBe(200);
    });

    test("keeps paid receipts readable on pin mismatch while blocking signing", async () => {
      const paidState = xdr.ScVal.scvVec([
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
            val: nativeToScVal(90_000_000n, { type: "i128" }),
          }),
        ]),
      ]);
      const api = directRoutes({
        origin,
        rpc: makeRpc({
          wasmDigest: "0".repeat(64),
          link: linkEntry(2n, paidState),
        }),
        store: direct,
      });

      const getRes = await api.get(req("/api/direct/2"), "2");
      expect(getRes.status).toBe(200);
      const body = await getRes.json();
      expect(body.deploymentVerified).toBe(false);
      expect(body.state.status).toBe("paid");

      const prepRes = await api.prepare(
        req("/api/direct/2/prepare", "POST", {
          payer,
          authorizedPrice: "90000000",
        }),
        "2",
      );
      expect(prepRes.status).toBe(503);
    });

    test("keeps locked deliverable hidden while open and unlocks once paid on-chain", async () => {
      const [owner] = await pg`
        INSERT INTO workspace_accounts (network, address)
        VALUES (${TESTNET_DIRECT_PIN.network}, ${Keypair.random().publicKey()})
        RETURNING id
      `;
      await direct.saveLinkMetadata({
        network: TESTNET_DIRECT_PIN.network,
        contractId: TESTNET_DIRECT_PIN.contractId,
        onChainId: 3n,
        ownerId: owner.id,
        merchantName: "Studio Vault",
        title: "UI System",
        recipientLabels: { [creator]: "Private Ana" },
        deliveryPreview: "Preview: 120 components",
        deliveryUrl: "https://vault.example.com/ui-system.fig",
        deliveryNote: "Thank you for paying!",
      });

      const openApi = directRoutes({
        origin,
        rpc: makeRpc({ link: linkEntry(3n) }),
        store: direct,
      });
      const openGet = await openApi.get(req("/api/direct/3"), "3");
      expect(openGet.status).toBe(200);
      const openBody = await openGet.json();
      expect(openBody.delivery).toEqual({
        locked: true,
        preview: "Preview: 120 components",
      });
      expect(JSON.stringify(openBody)).not.toContain("vault.example.com");

      const lockedRes = await openApi.delivery(
        req("/api/direct/3/delivery"),
        "3",
      );
      expect(lockedRes.status).toBe(403);
      expect(await lockedRes.json()).toMatchObject({ code: "DELIVERY_LOCKED" });

      const paidState = xdr.ScVal.scvVec([
        nativeToScVal("Paid", { type: "symbol" }),
        xdr.ScVal.scvMap([
          new xdr.ScMapEntry({
            key: nativeToScVal("at", { type: "symbol" }),
            val: nativeToScVal(1_500n, { type: "u64" }),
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
            val: nativeToScVal(90_000_000n, { type: "i128" }),
          }),
        ]),
      ]);
      const paidApi = directRoutes({
        origin,
        rpc: makeRpc({ link: linkEntry(3n, paidState) }),
        store: direct,
      });
      const paidGet = await paidApi.get(req("/api/direct/3"), "3");
      expect(paidGet.status).toBe(200);
      const paidBody = await paidGet.json();
      expect(paidBody.delivery).toEqual({
        locked: false,
        preview: "Preview: 120 components",
        unlocked: {
          url: "https://vault.example.com/ui-system.fig",
          note: "Thank you for paying!",
        },
      });

      const unlockedRes = await paidApi.delivery(
        req("/api/direct/3/delivery"),
        "3",
      );
      expect(unlockedRes.status).toBe(200);
      expect(await unlockedRes.json()).toMatchObject({
        url: "https://vault.example.com/ui-system.fig",
        note: "Thank you for paying!",
        payer,
        paidAt: "1500",
      });
    });
  },
);
