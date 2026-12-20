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
import { TESTNET_ESCROW_PINS } from "../lib/protected-escrow";
import { protectedEscrowRoutes } from "../lib/protected-routes";

const origin = "https://novo.test";
const ESCROW_ID = "CA4N6S3325DIVEO5WNWTHRJGEZHMDHGYJMQAYNMSUVP4SNQBCXLZ6MRW";
const RELEASE_ID = "CBLOMNZ3RMMYDB4JKZKZEWW2KSA3CVA23K47LRCCOG7YYXBHA5R4GYI3";
const RESOLUTION_ID =
  "CAGKUV4F5LMUMVKLKBZNIKM5TYCNNMB5KSM6J33BG3I744EC3BR33LGA";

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

function makeSplitsScVal(milestones) {
  return xdr.ScVal.scvVec(
    milestones.map((ms) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("recipients", { type: "symbol" }),
          val: xdr.ScVal.scvVec(
            ms.recipients.map((r) =>
              xdr.ScVal.scvVec([
                new Address(r.address).toScVal(),
                nativeToScVal(r.bps, { type: "u32" }),
              ]),
            ),
          ),
        }),
      ]),
    ),
  );
}

function wasmInstance(contractId, wasmHex, storage = []) {
  return {
    key: new Contract(contractId).getFootprint(),
    val: xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({
        ext: xdr.ExtensionPoint.v0(),
        contract: new Contract(contractId).address().toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
        val: xdr.ScVal.scvContractInstance(
          new xdr.ScContractInstance({
            executable: xdr.ContractExecutable.contractExecutableWasm(
              new xdr.Hash(Buffer.from(wasmHex, "hex")),
            ),
            storage,
          }),
        ),
      }),
    ),
    liveUntilLedgerSeq: 7_000_000,
  };
}

function sacInstance() {
  return {
    key: new Contract(TESTNET_ESCROW_PINS.usdcSac).getFootprint(),
    val: xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({
        ext: xdr.ExtensionPoint.v0(),
        contract: new Contract(TESTNET_ESCROW_PINS.usdcSac)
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
    ),
    liveUntilLedgerSeq: 9_000_000,
  };
}

function buildRpc(p, milestones) {
  const cfgKey = xdr.ScVal.scvVec([
    nativeToScVal("Config", { type: "symbol" }),
  ]);
  const relCfg = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("asset", { type: "symbol" }),
      val: new Address(TESTNET_ESCROW_PINS.usdcSac).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("client", { type: "symbol" }),
      val: new Address(p.client).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("escrow", { type: "symbol" }),
      val: new Address(ESCROW_ID).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("splits", { type: "symbol" }),
      val: makeSplitsScVal(milestones),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("trustless_work_fee", { type: "symbol" }),
      val: new Address(p.fee).toScVal(),
    }),
  ]);
  const resCfg = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("asset", { type: "symbol" }),
      val: new Address(TESTNET_ESCROW_PINS.usdcSac).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("client", { type: "symbol" }),
      val: new Address(p.client).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("escrow", { type: "symbol" }),
      val: new Address(ESCROW_ID).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("resolver", { type: "symbol" }),
      val: new Address(p.resolver).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("splits", { type: "symbol" }),
      val: makeSplitsScVal(milestones),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("trustless_work_fee", { type: "symbol" }),
      val: new Address(p.fee).toScVal(),
    }),
  ]);
  const escrowKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Contract(ESCROW_ID).address().toScAddress(),
      key: xdr.ScVal.scvVec([nativeToScVal("Escrow", { type: "symbol" })]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const escrowVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("milestones", { type: "symbol" }),
      val: xdr.ScVal.scvVec(
        milestones.map((ms) =>
          xdr.ScVal.scvMap([
            new xdr.ScMapEntry({
              key: nativeToScVal("amount", { type: "symbol" }),
              val: nativeToScVal(BigInt(ms.amount), { type: "i128" }),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("receiver", { type: "symbol" }),
              val: new Address(RELEASE_ID).toScVal(),
            }),
          ]),
        ),
      ),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("platform_fee", { type: "symbol" }),
      val: nativeToScVal(0, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("roles", { type: "symbol" }),
      val: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("admin", { type: "symbol" }),
          val: new Address(p.admin).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("approvers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(p.client).toScVal()]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("dispute_resolvers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(RESOLUTION_ID).toScVal()]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("release_signers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(RELEASE_ID).toScVal()]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("service_providers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(p.creator).toScVal()]),
        }),
      ]),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("trustline", { type: "symbol" }),
      val: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("address", { type: "symbol" }),
          val: new Address(TESTNET_ESCROW_PINS.usdcSac).toScVal(),
        }),
      ]),
    }),
  ]);
  const entries = [
    wasmInstance(ESCROW_ID, TESTNET_ESCROW_PINS.trustlessWorkV2Wasm),
    wasmInstance(RELEASE_ID, TESTNET_ESCROW_PINS.releaseRouteWasm, [
      new xdr.ScMapEntry({ key: cfgKey, val: relCfg }),
    ]),
    wasmInstance(RESOLUTION_ID, TESTNET_ESCROW_PINS.resolutionRouteWasm, [
      new xdr.ScMapEntry({ key: cfgKey, val: resCfg }),
    ]),
    sacInstance(),
    {
      key: escrowKey,
      val: xdr.LedgerEntryData.contractData(
        new xdr.ContractDataEntry({
          ext: xdr.ExtensionPoint.v0(),
          contract: new Contract(ESCROW_ID).address().toScAddress(),
          key: xdr.ScVal.scvVec([nativeToScVal("Escrow", { type: "symbol" })]),
          durability: xdr.ContractDataDurability.persistent,
          val: escrowVal,
        }),
      ),
      liveUntilLedgerSeq: 7_000_000,
    },
  ];
  const byKey = new Map(entries.map((e) => [e.key.toXDR("base64"), e]));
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
      latestLedger: 6_360_000,
      entries: keys.map((k) => byKey.get(k.toXDR("base64"))).filter(Boolean),
    })),
    getAccount: vi.fn(async (pub) => new Account(pub, "1")),
    simulateTransaction: vi.fn(async () => ({
      id: "sim-1",
      latestLedger: 6_360_000,
      events: [],
      transactionData: new SorobanDataBuilder(txData.toXDR("base64")),
      minResourceFee: "180000",
      _parsed: true,
      result: { auth: [], retval: xdr.ScVal.scvVoid() },
    })),
    sendTransaction: vi.fn(),
    pollTransaction: vi.fn(),
  };
}

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "protected escrow API routes",
  () => {
    const { store, escrow } = testStore();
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
          { account: w.account, network: w.network },
        ),
      );
      const { xdr: cx } = await ch.json();
      const proof = ch.cookies.get("__Host-novo-challenge").value;
      const v = await authApi.verify(
        req(
          "/api/auth/verify",
          "POST",
          `__Host-novo-challenge=${proof}`,
          {},
          { account: w.account, network: w.network, signedXdr: w.sign(cx) },
        ),
      );
      return {
        cookie: `__Host-novo-session=${v.cookies.get("__Host-novo-session").value}`,
        headers: { "x-novo-account": w.account, "x-novo-network": w.network },
      };
    }

    function signedInvoke(actor, contractId, fnName, ...args) {
      return new TransactionBuilder(new Account(actor, "1"), {
        fee: "100",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(new Contract(contractId).call(fnName, ...args))
        .setTimeout(300)
        .build()
        .toXDR();
    }

    test("blocks all endpoints when feature gate is disabled", async () => {
      const disabled = protectedEscrowRoutes({
        origin,
        enabled: false,
        auth: identity,
        rpc: buildRpc(
          {
            creator: Keypair.random().publicKey(),
            client: Keypair.random().publicKey(),
            resolver: Keypair.random().publicKey(),
            admin: Keypair.random().publicKey(),
            fee: Keypair.random().publicKey(),
          },
          [
            {
              amount: "40000000",
              recipients: [
                { address: Keypair.random().publicKey(), bps: 10000 },
              ],
            },
            {
              amount: "60000000",
              recipients: [
                { address: Keypair.random().publicKey(), bps: 10000 },
              ],
            },
          ],
        ),
        escrow,
      });
      const res = await disabled.list(req("/api/escrow", "GET", ""));
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ code: "PROTECTED_DISABLED" });
    });

    test("runs full E1–E6 HTTP lifecycle with privacy isolation, pending recovery and purge", async () => {
      const creator = makeWallet();
      const client = makeWallet();
      const resolver = makeWallet();
      const collab = makeWallet();
      const stranger = makeWallet();
      const admin = Keypair.random().publicKey();
      const fee = Keypair.random().publicKey();
      const milestones = [
        {
          title: "Design",
          amount: "40000000",
          revisionAllowance: 1,
          criteria: [{ id: "ui", label: "UI", requiredEvidence: "Figma URL" }],
          recipients: [
            { address: creator.account, bps: 7000 },
            { address: collab.account, bps: 3000 },
          ],
        },
        {
          title: "Delivery",
          amount: "60000000",
          revisionAllowance: 1,
          criteria: [
            { id: "code", label: "Code", requiredEvidence: "Commit hash" },
          ],
          recipients: [
            { address: creator.account, bps: 6000 },
            { address: collab.account, bps: 4000 },
          ],
        },
      ];
      const rpc = buildRpc(
        {
          creator: creator.account,
          client: client.account,
          resolver: resolver.account,
          admin,
          fee,
        },
        milestones,
      );
      let now = 1_000n;
      const api = protectedEscrowRoutes({
        origin,
        enabled: true,
        auth: identity,
        rpc,
        escrow,
        nowSec: () => now,
      });

      const unauth = await api.list(req("/api/escrow", "GET", ""));
      expect(unauth.status).toBe(401);

      const sCreator = await signIn(creator);
      const sClient = await signIn(client);
      const sResolver = await signIn(resolver);
      const sStranger = await signIn(stranger);

      const createdRes = await api.create(
        req("/api/escrow", "POST", sCreator.cookie, sCreator.headers, {
          clientAddress: client.account,
          resolverAddress: resolver.account,
          merchantName: "Studio Norte",
          title: "MVP Build",
          principal: "100000000",
          recipientLabels: { [creator.account]: "Lead" },
          milestones,
        }),
      );
      expect(createdRes.status).toBe(201);
      const { id, termsHash } = await createdRes.json();

      // Stranger and pre-dispute resolver denied.
      expect(
        (
          await api.get(
            req(
              `/api/escrow/${id}`,
              "GET",
              sStranger.cookie,
              sStranger.headers,
            ),
            id,
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await api.get(
            req(
              `/api/escrow/${id}`,
              "GET",
              sResolver.cookie,
              sResolver.headers,
            ),
            id,
          )
        ).status,
      ).toBe(403);

      // Client accepts exact termsHash, creator binds verified contracts.
      expect(
        (
          await api.accept(
            req(
              `/api/escrow/${id}/accept`,
              "POST",
              sClient.cookie,
              sClient.headers,
              {
                termsHash,
              },
            ),
            id,
          )
        ).status,
      ).toBe(200);
      expect(
        (
          await api.bind(
            req(
              `/api/escrow/${id}/bind`,
              "POST",
              sCreator.cookie,
              sCreator.headers,
              {
                escrowContractId: ESCROW_ID,
                releaseRouteId: RELEASE_ID,
                resolutionRouteId: RESOLUTION_ID,
                adminAddress: admin,
                feeAddress: fee,
              },
            ),
            id,
          )
        ).status,
      ).toBe(200);

      // Substituted contract rejected BEFORE sendTransaction.
      const badXdr = signedInvoke(client.account, RESOLUTION_ID, "fund_escrow");
      const badSub = await api.submitAction(
        req(
          `/api/escrow/${id}/submit-action`,
          "POST",
          sClient.cookie,
          sClient.headers,
          {
            action: "fund",
            amount: "100000000",
            signedXdr: badXdr,
          },
        ),
        id,
      );
      expect(badSub.status).toBe(400);
      expect(rpc.sendTransaction).not.toHaveBeenCalled();

      // Fund: first attempt returns pending (202), then confirmed (200).
      const fundXdr = signedInvoke(client.account, ESCROW_ID, "fund_escrow");
      rpc.sendTransaction.mockResolvedValueOnce({
        status: "PENDING",
        hash: "1".repeat(64),
      });
      rpc.pollTransaction.mockResolvedValueOnce({ status: "NOT_FOUND" });
      const pendingFund = await api.submitAction(
        req(
          `/api/escrow/${id}/submit-action`,
          "POST",
          sClient.cookie,
          sClient.headers,
          {
            action: "fund",
            amount: "100000000",
            signedXdr: fundXdr,
          },
        ),
        id,
      );
      expect(pendingFund.status).toBe(202);
      expect(
        await escrow.listPendingAttempts(Networks.TESTNET, id),
      ).toHaveLength(1);

      const fundXdr2 = new TransactionBuilder(
        new Account(client.account, "2"),
        {
          fee: "100",
          networkPassphrase: Networks.TESTNET,
        },
      )
        .addOperation(new Contract(ESCROW_ID).call("fund_escrow"))
        .setTimeout(300)
        .build()
        .toXDR();
      rpc.sendTransaction.mockResolvedValueOnce({
        status: "PENDING",
        hash: "2".repeat(64),
      });
      rpc.pollTransaction.mockResolvedValueOnce({
        status: "SUCCESS",
        ledger: 6_360_010,
      });
      expect(
        (
          await api.submitAction(
            req(
              `/api/escrow/${id}/submit-action`,
              "POST",
              sClient.cookie,
              sClient.headers,
              {
                action: "fund",
                amount: "100000000",
                signedXdr: fundXdr2,
              },
            ),
            id,
          )
        ).status,
      ).toBe(200);

      // Deliver -> Revision -> Re-deliver -> Approve -> Release M0.
      expect(
        (
          await api.deliver(
            req(
              `/api/escrow/${id}/milestones/0/deliver`,
              "POST",
              sCreator.cookie,
              sCreator.headers,
              {
                evidence: [{ criterionId: "ui", reference: "figma://v1" }],
              },
            ),
            id,
            "0",
          )
        ).status,
      ).toBe(200);
      now = 2_000n;
      expect(
        (
          await api.revision(
            req(
              `/api/escrow/${id}/milestones/0/revision`,
              "POST",
              sClient.cookie,
              sClient.headers,
              {
                targetVersion: 1,
                unmetCriteria: ["ui"],
                reason: "Refine typography",
              },
            ),
            id,
            "0",
          )
        ).status,
      ).toBe(200);
      await api.deliver(
        req(
          `/api/escrow/${id}/milestones/0/deliver`,
          "POST",
          sCreator.cookie,
          sCreator.headers,
          {
            evidence: [{ criterionId: "ui", reference: "figma://v2" }],
          },
        ),
        id,
        "0",
      );

      rpc.sendTransaction.mockResolvedValueOnce({
        status: "PENDING",
        hash: "3".repeat(64),
      });
      rpc.pollTransaction.mockResolvedValueOnce({
        status: "SUCCESS",
        ledger: 6_360_020,
      });
      expect(
        (
          await api.submitAction(
            req(
              `/api/escrow/${id}/submit-action`,
              "POST",
              sClient.cookie,
              sClient.headers,
              {
                action: "approve",
                milestoneIndex: 0,
                signedXdr: signedInvoke(
                  client.account,
                  ESCROW_ID,
                  "approve_milestones",
                ),
              },
            ),
            id,
          )
        ).status,
      ).toBe(200);

      rpc.sendTransaction.mockResolvedValueOnce({
        status: "PENDING",
        hash: "4".repeat(64),
      });
      rpc.pollTransaction.mockResolvedValueOnce({
        status: "SUCCESS",
        ledger: 6_360_021,
      });
      expect(
        (
          await api.submitAction(
            req(
              `/api/escrow/${id}/submit-action`,
              "POST",
              sClient.cookie,
              sClient.headers,
              {
                action: "release",
                milestoneIndex: 0,
                signedXdr: signedInvoke(client.account, RELEASE_ID, "release"),
              },
            ),
            id,
          )
        ).status,
      ).toBe(200);

      // Dispute M1 -> resolver gains scoped access -> resolve M1 -> purge evidence.
      await api.deliver(
        req(
          `/api/escrow/${id}/milestones/1/deliver`,
          "POST",
          sCreator.cookie,
          sCreator.headers,
          {
            evidence: [{ criterionId: "code", reference: "commit:123" }],
          },
        ),
        id,
        "1",
      );
      rpc.sendTransaction.mockResolvedValueOnce({
        status: "PENDING",
        hash: "5".repeat(64),
      });
      rpc.pollTransaction.mockResolvedValueOnce({
        status: "SUCCESS",
        ledger: 6_360_030,
      });
      expect(
        (
          await api.submitAction(
            req(
              `/api/escrow/${id}/submit-action`,
              "POST",
              sCreator.cookie,
              sCreator.headers,
              {
                action: "dispute",
                milestoneIndex: 1,
                reason: "Client offline",
                signedXdr: signedInvoke(
                  creator.account,
                  ESCROW_ID,
                  "dispute_milestones",
                ),
              },
            ),
            id,
          )
        ).status,
      ).toBe(200);

      const resolverGet = await api.get(
        req(`/api/escrow/${id}`, "GET", sResolver.cookie, sResolver.headers),
        id,
      );
      expect(resolverGet.status).toBe(200);
      const rBody = await resolverGet.json();
      expect(rBody.agreement.milestones).toHaveLength(1);
      expect(rBody.agreement.recipientLabels).toBeUndefined();

      rpc.sendTransaction.mockResolvedValueOnce({
        status: "PENDING",
        hash: "6".repeat(64),
      });
      rpc.pollTransaction.mockResolvedValueOnce({
        status: "SUCCESS",
        ledger: 6_360_040,
      });
      expect(
        (
          await api.submitAction(
            req(
              `/api/escrow/${id}/submit-action`,
              "POST",
              sResolver.cookie,
              sResolver.headers,
              {
                action: "resolve",
                milestoneIndex: 1,
                clientGross: "15000000",
                teamGross: "45000000",
                signedXdr: signedInvoke(
                  resolver.account,
                  RESOLUTION_ID,
                  "resolve",
                ),
              },
            ),
            id,
          )
        ).status,
      ).toBe(200);

      const purgeRes = await api.purge(
        req(
          `/api/escrow/${id}/milestones/1/purge`,
          "POST",
          sResolver.cookie,
          sResolver.headers,
          {},
        ),
        id,
        "1",
      );
      expect(purgeRes.status).toBe(200);
      expect(await purgeRes.json()).toEqual({
        deletedSubmissions: 1,
        deletedFeedback: 0,
      });

      const finalCreator = await (
        await api.get(
          req(`/api/escrow/${id}`, "GET", sCreator.cookie, sCreator.headers),
          id,
        )
      ).json();
      expect(finalCreator.agreement.status).toBe("closed");
      expect(finalCreator.agreement.heldAmount).toBe("0");
    });

    test("gates guided deploy endpoints strictly to creator on accepted agreements", async () => {
      const creator = makeWallet();
      const client = makeWallet();
      const resolver = makeWallet();
      const stranger = makeWallet();
      const feeAddr = Keypair.random().publicKey();

      const sCreator = await signIn(creator);
      const sClient = await signIn(client);
      const sStranger = await signIn(stranger);

      const rpc = buildRpc(
        {
          creator: creator.account,
          client: client.account,
          resolver: resolver.account,
          admin: creator.account,
          fee: feeAddr,
        },
        [
          {
            amount: "10000000",
            recipients: [{ address: creator.account, bps: 10_000 }],
          },
          {
            amount: "10000000",
            recipients: [{ address: creator.account, bps: 10_000 }],
          },
        ],
      );
      const api = protectedEscrowRoutes({
        origin,
        enabled: true,
        auth: identity,
        rpc,
        escrow,
        defaultFeeAddress: feeAddr,
      });

      const created = await (
        await api.create(
          req("/api/escrow", "POST", sCreator.cookie, sCreator.headers, {
            clientAddress: client.account,
            resolverAddress: resolver.account,
            merchantName: "Studio Norte",
            title: "Deploy Wizard Test",
            principal: "20000000",
            milestones: [
              {
                title: "Stage 1",
                amount: "10000000",
                revisionAllowance: 1,
                criteria: [
                  { id: "c1", label: "Link", requiredEvidence: "URL" },
                ],
                recipients: [{ address: creator.account, bps: 10_000 }],
              },
              {
                title: "Stage 2",
                amount: "10000000",
                revisionAllowance: 1,
                criteria: [
                  { id: "c1", label: "Link", requiredEvidence: "URL" },
                ],
                recipients: [{ address: creator.account, bps: 10_000 }],
              },
            ],
          }),
        )
      ).json();
      await api.accept(
        req(
          `/api/escrow/${created.id}/accept`,
          "POST",
          sClient.cookie,
          sClient.headers,
          { termsHash: created.termsHash },
        ),
        created.id,
      );

      // Client and stranger rejected on deployStatus
      expect(
        (
          await api.deployStatus(
            req(
              `/api/escrow/${created.id}/deploy-status`,
              "GET",
              sClient.cookie,
              sClient.headers,
            ),
            created.id,
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await api.deployStatus(
            req(
              `/api/escrow/${created.id}/deploy-status`,
              "GET",
              sStranger.cookie,
              sStranger.headers,
            ),
            created.id,
          )
        ).status,
      ).toBe(403);

      // Creator gets deployStatus + prepares + submits step 1
      const statusRes = await api.deployStatus(
        req(
          `/api/escrow/${created.id}/deploy-status`,
          "GET",
          sCreator.cookie,
          sCreator.headers,
        ),
        created.id,
      );
      expect(statusRes.status).toBe(200);
      const statusBody = await statusRes.json();
      expect(statusBody.defaultFeeAddress).toBe(feeAddr);
      expect(statusBody.steps.deploy_escrow).toBe(false);

      const prepRes = await api.prepareDeploy(
        req(
          `/api/escrow/${created.id}/prepare-deploy`,
          "POST",
          sCreator.cookie,
          sCreator.headers,
          { step: "deploy_escrow", feeAddress: feeAddr },
        ),
        created.id,
      );
      expect(prepRes.status).toBe(200);
      const prepBody = await prepRes.json();
      const signedXdr = creator.sign(prepBody.xdr);

      rpc.sendTransaction.mockResolvedValueOnce({
        status: "PENDING",
        hash: "9".repeat(64),
      });
      rpc.pollTransaction.mockResolvedValueOnce({
        status: "SUCCESS",
        ledger: 6_360_100,
      });
      const subRes = await api.submitDeploy(
        req(
          `/api/escrow/${created.id}/submit-deploy`,
          "POST",
          sCreator.cookie,
          sCreator.headers,
          { step: "deploy_escrow", signedXdr },
        ),
        created.id,
      );
      expect(subRes.status).toBe(200);
      expect(await subRes.json()).toMatchObject({
        status: "confirmed",
        ledger: 6_360_100,
      });
    });
  },
);
