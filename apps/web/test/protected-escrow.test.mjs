import { describe, expect, test, vi } from "vitest";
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
import {
  LOCK_RISK_DISCLOSURE,
  ProtectedEscrowError,
  TESTNET_ESCROW_PINS,
  prepareEscrowAction,
  verifyAgreementContracts,
  verifySignedEscrowEnvelope,
} from "../lib/protected-escrow";

function makeParticipants() {
  return {
    escrowContractId: Address.fromString(
      "CA4N6S3325DIVEO5WNWTHRJGEZHMDHGYJMQAYNMSUVP4SNQBCXLZ6MRW",
    ).toString(),
    releaseRouteId: Address.fromString(
      "CBLOMNZ3RMMYDB4JKZKZEWW2KSA3CVA23K47LRCCOG7YYXBHA5R4GYI3",
    ).toString(),
    resolutionRouteId: Address.fromString(
      "CAGKUV4F5LMUMVKLKBZNIKM5TYCNNMB5KSM6J33BG3I744EC3BR33LGA",
    ).toString(),
    adminAddress: Keypair.random().publicKey(),
    feeAddress: Keypair.random().publicKey(),
    creatorAddress: Keypair.random().publicKey(),
    clientAddress: Keypair.random().publicKey(),
    resolverAddress: Keypair.random().publicKey(),
    collabAddress: Keypair.random().publicKey(),
  };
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

function buildMockRpc(p, milestones, overrides = {}) {
  const releaseCfgVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("asset", { type: "symbol" }),
      val: new Address(TESTNET_ESCROW_PINS.usdcSac).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("client", { type: "symbol" }),
      val: new Address(p.clientAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("escrow", { type: "symbol" }),
      val: new Address(p.escrowContractId).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("splits", { type: "symbol" }),
      val: makeSplitsScVal(milestones),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("trustless_work_fee", { type: "symbol" }),
      val: new Address(p.feeAddress).toScVal(),
    }),
  ]);
  const resolutionCfgVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("asset", { type: "symbol" }),
      val: new Address(TESTNET_ESCROW_PINS.usdcSac).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("client", { type: "symbol" }),
      val: new Address(p.clientAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("escrow", { type: "symbol" }),
      val: new Address(p.escrowContractId).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("resolver", { type: "symbol" }),
      val: new Address(overrides.routeResolver ?? p.resolverAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("splits", { type: "symbol" }),
      val: makeSplitsScVal(milestones),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("trustless_work_fee", { type: "symbol" }),
      val: new Address(p.feeAddress).toScVal(),
    }),
  ]);

  const configKey = xdr.ScVal.scvVec([
    nativeToScVal("Config", { type: "symbol" }),
  ]);
  const escrowKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Contract(p.escrowContractId).address().toScAddress(),
      key: xdr.ScVal.scvVec([nativeToScVal("Escrow", { type: "symbol" })]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const escrowDataVal = xdr.ScVal.scvMap([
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
              val: new Address(
                overrides.receiver ?? p.releaseRouteId,
              ).toScVal(),
            }),
          ]),
        ),
      ),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("platform_fee", { type: "symbol" }),
      val: nativeToScVal(overrides.platformFee ?? 0, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("roles", { type: "symbol" }),
      val: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("admin", { type: "symbol" }),
          val: new Address(p.adminAddress).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("approvers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(p.clientAddress).toScVal()]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("dispute_resolvers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(p.resolutionRouteId).toScVal()]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("release_signers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(p.releaseRouteId).toScVal()]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("service_providers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(p.creatorAddress).toScVal()]),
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
    wasmInstance(
      p.escrowContractId,
      overrides.escrowWasm ?? TESTNET_ESCROW_PINS.trustlessWorkV2Wasm,
    ),
    wasmInstance(p.releaseRouteId, TESTNET_ESCROW_PINS.releaseRouteWasm, [
      new xdr.ScMapEntry({ key: configKey, val: releaseCfgVal }),
    ]),
    wasmInstance(p.resolutionRouteId, TESTNET_ESCROW_PINS.resolutionRouteWasm, [
      new xdr.ScMapEntry({ key: configKey, val: resolutionCfgVal }),
    ]),
    sacInstance(),
    {
      key: escrowKey,
      val: xdr.LedgerEntryData.contractData(
        new xdr.ContractDataEntry({
          ext: xdr.ExtensionPoint.v0(),
          contract: new Contract(p.escrowContractId).address().toScAddress(),
          key: xdr.ScVal.scvVec([nativeToScVal("Escrow", { type: "symbol" })]),
          durability: xdr.ContractDataDurability.persistent,
          val: escrowDataVal,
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

describe("protected escrow adapter", () => {
  test("verifies pinned WASMs, route configs, roles and rejects tampering", async () => {
    const p = makeParticipants();
    const milestones = [
      {
        amount: "16000000",
        recipients: [
          { address: p.creatorAddress, bps: 7000 },
          { address: p.collabAddress, bps: 3000 },
        ],
      },
      {
        amount: "24000000",
        recipients: [
          { address: p.creatorAddress, bps: 6000 },
          { address: p.collabAddress, bps: 4000 },
        ],
      },
    ];
    const candidate = { ...p, asset: TESTNET_ESCROW_PINS.usdcSac, milestones };

    const ok = await verifyAgreementContracts(
      buildMockRpc(p, milestones),
      candidate,
    );
    expect(ok.verified).toBe(true);
    expect(ok.ledger).toBe(6_360_000);

    await expect(
      verifyAgreementContracts(
        buildMockRpc(p, milestones, { escrowWasm: "aa".repeat(32) }),
        candidate,
      ),
    ).rejects.toMatchObject({ code: "PIN_MISMATCH" });

    await expect(
      verifyAgreementContracts(
        buildMockRpc(p, milestones, { receiver: p.creatorAddress }),
        candidate,
      ),
    ).rejects.toMatchObject({ code: "PIN_MISMATCH" });

    await expect(
      verifyAgreementContracts(
        buildMockRpc(p, milestones, { routeResolver: p.clientAddress }),
        candidate,
      ),
    ).rejects.toMatchObject({ code: "PIN_MISMATCH" });

    await expect(
      verifyAgreementContracts(
        buildMockRpc(p, milestones, { platformFee: 50 }),
        candidate,
      ),
    ).rejects.toMatchObject({ code: "PIN_MISMATCH" });
  });

  test("prepares fund, release, resolve (partial/full) and withdraw_excess with exact fee math", async () => {
    const p = makeParticipants();
    const milestones = [
      {
        index: 0,
        title: "Design",
        amount: "40000000",
        status: "approved",
        revisionAllowance: 1,
        revisionsUsed: 0,
        currentVersion: 1,
        settledReleased: "0",
        settledReturned: "0",
        settledFee: "0",
        recipients: [
          { address: p.creatorAddress, bps: 7000 },
          { address: p.collabAddress, bps: 3000 },
        ],
      },
      {
        index: 1,
        title: "Delivery",
        amount: "60000000",
        status: "disputed",
        revisionAllowance: 1,
        revisionsUsed: 0,
        currentVersion: 1,
        settledReleased: "0",
        settledReturned: "0",
        settledFee: "0",
        recipients: [
          { address: p.creatorAddress, bps: 6000 },
          { address: p.collabAddress, bps: 4000 },
        ],
      },
    ];
    const baseView = {
      id: "00000000-0000-0000-0000-000000000001",
      network: Networks.TESTNET,
      role: "client",
      status: "awaiting_funding",
      merchantName: "Studio Norte",
      title: "Build",
      asset: TESTNET_ESCROW_PINS.usdcSac,
      principal: "100000000",
      feeBps: 30,
      fundedAmount: "0",
      heldAmount: "0",
      releasedAmount: "0",
      returnedAmount: "0",
      escrowFeesAmount: "0",
      shortfallAmount: "100000000",
      excessAmount: "0",
      termsHash: "a".repeat(64),
      createdAt: new Date().toISOString(),
      ...p,
      milestones,
    };
    const rpc = buildMockRpc(p, milestones);

    const fund = await prepareEscrowAction(rpc, baseView, {
      action: "fund",
      actor: p.clientAddress,
      amount: 100_000_000n,
    });
    expect(fund.targetContract).toBe(p.escrowContractId);
    expect(fund.disclosure).toBe(LOCK_RISK_DISCLOSURE);

    const release = await prepareEscrowAction(
      rpc,
      { ...baseView, status: "active" },
      { action: "release", actor: p.clientAddress, milestoneIndex: 0 },
    );
    expect(release.targetContract).toBe(p.releaseRouteId);
    expect(release.releaseBreakdown).toEqual({
      gross: "40000000",
      escrowFee: "120000",
      teamNet: "39880000",
      credits: [
        { address: p.creatorAddress, amount: "27916000" },
        { address: p.collabAddress, amount: "11964000" },
      ],
    });

    const resolvePartial = await prepareEscrowAction(
      rpc,
      { ...baseView, status: "active" },
      {
        action: "resolve",
        actor: p.resolverAddress,
        milestoneIndex: 1,
        clientGross: 15_000_000n,
        teamGross: 45_000_000n,
      },
    );
    expect(resolvePartial.multisigRequired).toBe(true);
    expect(resolvePartial.resolutionBreakdown?.teamCredits).toEqual([
      { address: p.creatorAddress, amount: "26919000" },
      { address: p.collabAddress, amount: "17946000" },
    ]);

    const resolveFull = await prepareEscrowAction(
      rpc,
      { ...baseView, status: "active" },
      {
        action: "resolve",
        actor: p.resolverAddress,
        milestoneIndex: 1,
        clientGross: 60_000_000n,
        teamGross: 0n,
      },
    );
    expect(resolveFull.resolutionBreakdown?.teamCredits).toEqual([]);

    const excess = await prepareEscrowAction(
      rpc,
      {
        ...baseView,
        status: "needs_reconciliation",
        excessAmount: "2000000",
        milestones: milestones.map((m) => ({ ...m, status: "released" })),
      },
      {
        action: "withdraw_excess",
        actor: p.resolverAddress,
        amount: 2_000_000n,
      },
    );
    expect(excess.targetFunction).toBe("withdraw_excess");
  });

  test("rejects substituted contract, wrong function, wrong source and extra ops", () => {
    const p = makeParticipants();
    const validTx = new TransactionBuilder(new Account(p.clientAddress, "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        new Contract(p.releaseRouteId).call(
          "release",
          nativeToScVal(0, { type: "u32" }),
          nativeToScVal(39_880_000n, { type: "i128" }),
        ),
      )
      .setTimeout(300)
      .build();

    expect(
      verifySignedEscrowEnvelope(validTx.toXDR(), {
        actor: p.clientAddress,
        contractId: p.releaseRouteId,
        fnName: "release",
      }),
    ).toHaveLength(64);

    expect(() =>
      verifySignedEscrowEnvelope(validTx.toXDR(), {
        actor: p.clientAddress,
        contractId: p.resolutionRouteId,
        fnName: "release",
      }),
    ).toThrow(ProtectedEscrowError);

    expect(() =>
      verifySignedEscrowEnvelope(validTx.toXDR(), {
        actor: p.creatorAddress,
        contractId: p.releaseRouteId,
        fnName: "release",
      }),
    ).toThrow(ProtectedEscrowError);

    expect(() =>
      verifySignedEscrowEnvelope(validTx.toXDR(), {
        actor: p.clientAddress,
        contractId: p.releaseRouteId,
        fnName: "resolve",
      }),
    ).toThrow(ProtectedEscrowError);

    const twoOps = new TransactionBuilder(new Account(p.clientAddress, "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        new Contract(p.releaseRouteId).call(
          "release",
          nativeToScVal(0, { type: "u32" }),
        ),
      )
      .addOperation(
        new Contract(p.releaseRouteId).call(
          "release",
          nativeToScVal(1, { type: "u32" }),
        ),
      )
      .setTimeout(300)
      .build();
    expect(() =>
      verifySignedEscrowEnvelope(twoOps.toXDR(), {
        actor: p.clientAddress,
        contractId: p.releaseRouteId,
        fnName: "release",
      }),
    ).toThrow(ProtectedEscrowError);
  });
});
