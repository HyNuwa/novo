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
import { createIdentity } from "@novo/identity";
import { wallet as makeWallet } from "../../../packages/identity/test/wallet";
import { testStore } from "../../../packages/database/test/fixture.mjs";
import { authRoutes } from "../lib/auth";
import { TESTNET_DIRECT_PIN } from "../lib/direct-settlement";
import { workspaceLinksRoutes } from "../lib/workspace-links-routes";

const origin = "https://novo.test";
const collaborator = Keypair.random().publicKey();

function contractInstanceEntry() {
  const key = new Contract(TESTNET_DIRECT_PIN.contractId).getFootprint();
  const storage = [
    new xdr.ScMapEntry({
      key: nativeToScVal("Asset", { type: "symbol" }),
      val: new Address(TESTNET_DIRECT_PIN.usdcSac).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("LastId", { type: "symbol" }),
      val: nativeToScVal(2n, { type: "u64" }),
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
            new xdr.Hash(Buffer.from(TESTNET_DIRECT_PIN.wasmDigest, "hex")),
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

function linkEntry(id, creatorAddress, paidReceipt) {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Contract(TESTNET_DIRECT_PIN.contractId)
        .address()
        .toScAddress(),
      key: nativeToScVal(id, { type: "u64" }),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const stateVal = paidReceipt
    ? xdr.ScVal.scvVec([
        nativeToScVal("Paid", { type: "symbol" }),
        xdr.ScVal.scvMap([
          new xdr.ScMapEntry({
            key: nativeToScVal("at", { type: "symbol" }),
            val: nativeToScVal(paidReceipt.at, { type: "u64" }),
          }),
          new xdr.ScMapEntry({
            key: nativeToScVal("credits", { type: "symbol" }),
            val: xdr.ScVal.scvVec(
              paidReceipt.credits.map((amount) =>
                nativeToScVal(amount, { type: "i128" }),
              ),
            ),
          }),
          new xdr.ScMapEntry({
            key: nativeToScVal("payer", { type: "symbol" }),
            val: new Address(paidReceipt.payer).toScVal(),
          }),
          new xdr.ScMapEntry({
            key: nativeToScVal("price", { type: "symbol" }),
            val: nativeToScVal(paidReceipt.price, { type: "i128" }),
          }),
        ]),
      ])
    : xdr.ScVal.scvVec([nativeToScVal("Open", { type: "symbol" })]);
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
          val: stateVal,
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
              val: new Address(creatorAddress).toScVal(),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("early", { type: "symbol" }),
              val: xdr.ScVal.scvVec([
                nativeToScVal("None", { type: "symbol" }),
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
                  new Address(creatorAddress).toScVal(),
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

function makeRpc(creatorAddress, predictedId = 3n, paidReceipt) {
  const byKey = new Map(
    [
      contractInstanceEntry(),
      sacInstanceEntry(),
      linkEntry(predictedId, creatorAddress, paidReceipt),
    ].map((e) => [e.key.toXDR("base64"), e]),
  );
  const txData = new xdr.SorobanTransactionData({
    ext: xdr.ExtensionPoint.v0(),
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
      instructions: 100_000,
      diskReadBytes: 0,
      writeBytes: 0,
    }),
    resourceFee: xdr.Int64.fromString("180000"),
  });
  return {
    getNetwork: vi.fn(async () => ({ passphrase: Networks.TESTNET })),
    getLedgerEntries: vi.fn(async (...keys) => ({
      latestLedger: 6343850,
      entries: keys.map((k) => byKey.get(k.toXDR("base64"))).filter(Boolean),
    })),
    getLatestLedger: vi.fn(async () => ({ sequence: 6343850 })),
    getLedgers: vi.fn(async () => ({
      ledgers: [{ ledgerCloseTime: "1500" }],
    })),
    getAccount: vi.fn(async (pub) => new Account(pub, "1")),
    simulateTransaction: vi.fn(async () => ({
      id: "sim-1",
      latestLedger: 6343850,
      events: [],
      transactionData: new SorobanDataBuilder(txData.toXDR("base64")),
      minResourceFee: "180000",
      _parsed: true,
      result: { auth: [], retval: nativeToScVal(predictedId, { type: "u64" }) },
    })),
    sendTransaction: vi.fn(),
    pollTransaction: vi.fn(),
  };
}

function req(path, method, cookie, headers = {}, body) {
  return new NextRequest(origin + path, {
    method,
    headers: {
      origin,
      cookie,
      "content-type": "application/json",
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "workspace direct links routes",
  () => {
    const { store, direct } = testStore();
    const signer = makeWallet();
    const identity = createIdentity(signer.key, "novo.test", store);
    const authApi = authRoutes(origin, identity);

    async function signIn(w) {
      const ch = await authApi.challenge(
        req(
          "/api/auth/challenge",
          "POST",
          "",
          {},
          {
            account: w.account,
            network: w.network,
          },
        ),
      );
      const { xdr: challengeXdr } = await ch.json();
      const proof = ch.cookies.get("__Host-novo-challenge").value;
      const v = await authApi.verify(
        req(
          "/api/auth/verify",
          "POST",
          `__Host-novo-challenge=${proof}`,
          {},
          {
            account: w.account,
            network: w.network,
            signedXdr: w.sign(challengeXdr),
          },
        ),
      );
      return `__Host-novo-session=${v.cookies.get("__Host-novo-session").value}`;
    }

    test("requires valid session and origin, scopes private labels to owner, and supports publish/cancel", async () => {
      const alice = makeWallet();
      const bob = makeWallet();
      const rpc = makeRpc(alice.account, 3n);
      const api = workspaceLinksRoutes({
        origin,
        auth: identity,
        rpc,
        store: direct,
      });

      // Unauthenticated and bad origin fail closed.
      expect(
        (await api.list(req("/api/workspace/links", "GET", ""))).status,
      ).toBe(401);
      const aliceCookie = await signIn(alice);
      const aliceHeaders = {
        "x-novo-account": alice.account,
        "x-novo-network": alice.network,
      };
      expect(
        (
          await api.list(
            req("/api/workspace/links", "GET", aliceCookie, {
              ...aliceHeaders,
              origin: "https://evil.test",
            }),
          )
        ).status,
      ).toBe(403);

      // Prepare publish rejects 17 recipients.
      const tooMany = Array.from({ length: 17 }, (_, i) => ({
        address: Keypair.random().publicKey(),
        bps: i === 0 ? 592 : 588,
      }));
      expect(
        (
          await api.preparePublish(
            req(
              "/api/workspace/links/prepare-publish",
              "POST",
              aliceCookie,
              aliceHeaders,
              {
                merchantName: "Studio Norte",
                title: "Too many",
                base: "100000000",
                expiresAt: "5000",
                recipients: tooMany,
              },
            ),
          )
        ).status,
      ).toBe(400);

      // Prepare publish succeeds for valid 2-recipient split.
      const prep = await api.preparePublish(
        req(
          "/api/workspace/links/prepare-publish",
          "POST",
          aliceCookie,
          aliceHeaders,
          {
            merchantName: "Studio Norte",
            title: "Brand Sprint",
            base: "100000000",
            expiresAt: "5000",
            recipients: [
              { address: alice.account, bps: 7000 },
              { address: collaborator, bps: 3000 },
            ],
          },
        ),
      );
      expect(prep.status).toBe(200);
      const prepBody = await prep.json();
      expect(prepBody.predictedLinkId).toBe("3");
      expect(prepBody.novoFeeStroops).toBe("0");

      // Submit publish persists metadata only after confirmation.
      const pubTx = new TransactionBuilder(new Account(alice.account, "1"), {
        fee: "180100",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          new Contract(TESTNET_DIRECT_PIN.contractId).call(
            "publish",
            xdr.ScVal.scvMap([]),
          ),
        )
        .setTimeout(300)
        .build();
      rpc.sendTransaction.mockResolvedValueOnce({
        status: "PENDING",
        hash: "a".repeat(64),
      });
      rpc.pollTransaction.mockResolvedValueOnce({
        status: "SUCCESS",
        ledger: 6344001,
        returnValue: nativeToScVal(3n, { type: "u64" }),
      });

      const subRes = await api.submitPublish(
        req(
          "/api/workspace/links/submit-publish",
          "POST",
          aliceCookie,
          aliceHeaders,
          {
            signedXdr: pubTx.toXDR(),
            merchantName: "Studio Norte",
            title: "Brand Sprint",
            recipientLabels: {
              [alice.account]: "Ana (Owner)",
              [collaborator]: "Leo (Design)",
            },
          },
        ),
      );
      expect(subRes.status).toBe(200);
      expect(await subRes.json()).toMatchObject({
        status: "confirmed",
        linkId: "3",
        sharePath: "/pay/3",
      });

      // Owner sees private labels; another workspace sees none; public read omits labels.
      const aliceList = await (
        await api.list(
          req("/api/workspace/links", "GET", aliceCookie, aliceHeaders),
        )
      ).json();
      expect(aliceList.links).toHaveLength(1);
      expect(aliceList.links[0].recipientLabels[collaborator]).toBe(
        "Leo (Design)",
      );

      const bobCookie = await signIn(bob);
      const bobHeaders = {
        "x-novo-account": bob.account,
        "x-novo-network": bob.network,
      };
      const bobList = await (
        await api.list(
          req("/api/workspace/links", "GET", bobCookie, bobHeaders),
        )
      ).json();
      expect(bobList.links).toEqual([]);

      const publicMeta = await direct.getPublicLink(
        TESTNET_DIRECT_PIN.network,
        TESTNET_DIRECT_PIN.contractId,
        3n,
      );
      expect(publicMeta).toEqual({
        merchantName: "Studio Norte",
        title: "Brand Sprint",
      });

      // Non-creator cannot prepare cancel.
      const bobCancel = await api.prepareCancel(
        req(
          "/api/workspace/links/prepare-cancel",
          "POST",
          bobCookie,
          bobHeaders,
          {
            linkId: "3",
          },
        ),
      );
      expect(bobCancel.status).toBe(400);

      // Creator prepares and submits cancel; RPC ERROR returns 422.
      const aliceCancelPrep = await api.prepareCancel(
        req(
          "/api/workspace/links/prepare-cancel",
          "POST",
          aliceCookie,
          aliceHeaders,
          {
            linkId: "3",
          },
        ),
      );
      expect(aliceCancelPrep.status).toBe(200);
      const cancelTx = new TransactionBuilder(new Account(alice.account, "1"), {
        fee: "180100",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          new Contract(TESTNET_DIRECT_PIN.contractId).call(
            "cancel",
            nativeToScVal(3n, { type: "u64" }),
          ),
        )
        .setTimeout(300)
        .build();
      rpc.sendTransaction.mockResolvedValueOnce({ status: "ERROR" });
      const failedCancel = await api.submitCancel(
        req(
          "/api/workspace/links/submit-cancel",
          "POST",
          aliceCookie,
          aliceHeaders,
          {
            linkId: "3",
            signedXdr: cancelTx.toXDR(),
          },
        ),
      );
      expect(failedCancel.status).toBe(422);

      rpc.sendTransaction.mockResolvedValueOnce({
        status: "PENDING",
        hash: "b".repeat(64),
      });
      rpc.pollTransaction.mockResolvedValueOnce({
        status: "SUCCESS",
        ledger: 6344010,
      });
      const okCancel = await api.submitCancel(
        req(
          "/api/workspace/links/submit-cancel",
          "POST",
          aliceCookie,
          aliceHeaders,
          {
            linkId: "3",
            signedXdr: cancelTx.toXDR(),
          },
        ),
      );
      expect(okCancel.status).toBe(200);
      expect(await okCancel.json()).toMatchObject({
        status: "confirmed",
        linkId: "3",
      });

      // Mismatched wallet header revokes session.
      const switched = await api.list(
        req("/api/workspace/links", "GET", aliceCookie, {
          "x-novo-account": bob.account,
          "x-novo-network": alice.network,
        }),
      );
      expect(switched.status).toBe(401);
    });

    test("returns settled paidPrice distinct from base for paid links", async () => {
      const owner = makeWallet();
      const payer = makeWallet();
      const paidReceipt = {
        payer: payer.account,
        price: 90_000_000n,
        at: 1_600n,
        credits: [63_000_000n, 27_000_000n],
      };
      const rpc = makeRpc(owner.account, 4n, paidReceipt);
      const api = workspaceLinksRoutes({
        origin,
        auth: identity,
        rpc,
        store: direct,
      });

      const ownerCookie = await signIn(owner);
      const ownerHeaders = {
        "x-novo-account": owner.account,
        "x-novo-network": owner.network,
      };
      const ownerId = await identity.authorizeWorkspaceAccess(
        ownerCookie.split("=")[1].split(".")[0],
        { account: owner.account, network: owner.network },
        ownerCookie.split("=")[1].split(".")[1],
      );
      await direct.saveLinkMetadata({
        network: TESTNET_DIRECT_PIN.network,
        contractId: TESTNET_DIRECT_PIN.contractId,
        onChainId: 4n,
        ownerId,
        merchantName: "Studio Norte",
        title: "Early Bird Paid Link",
        recipientLabels: {
          [owner.account]: "Lead",
          [collaborator]: "Partner",
        },
      });

      const res = await api.list(
        req("/api/workspace/links", "GET", ownerCookie, ownerHeaders),
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.links).toHaveLength(1);
      expect(body.links[0]).toMatchObject({
        linkId: "4",
        state: "paid",
        base: "100000000",
        paidPrice: "90000000",
      });
    });
  },
);
