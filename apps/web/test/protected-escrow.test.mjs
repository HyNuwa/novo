import { describe, expect, test } from "vitest";
import {
  Account,
  Address,
  Contract,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import {
  LOCK_RISK_DISCLOSURE,
  ProtectedEscrowError,
  TESTNET_ESCROW_PINS,
  deriveEscrowDeploymentIds,
  inspectDeployProgress,
  prepareEscrowAction,
  prepareEscrowDeployStep,
  verifyAgreementContracts,
  verifySignedDeployEnvelope,
  verifySignedEscrowEnvelope,
} from "../lib/protected-escrow";

import { makeParticipants, buildMockRpc } from "./escrow-fixture.mjs";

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

  test("derives deterministic deploy IDs, inspects partial progress, prepares and verifies all 4 deploy steps", async () => {
    const p = makeParticipants();
    const id = "44444444-4444-4444-8444-444444444444";
    const derived = deriveEscrowDeploymentIds(id, p.creatorAddress);
    const derivedAgain = deriveEscrowDeploymentIds(id, p.creatorAddress);
    expect(derived.escrowContractId).toBe(derivedAgain.escrowContractId);
    expect(derived.releaseRouteId).toBe(derivedAgain.releaseRouteId);
    expect(derived.resolutionRouteId).toBe(derivedAgain.resolutionRouteId);
    expect(
      new Set([
        derived.escrowContractId,
        derived.releaseRouteId,
        derived.resolutionRouteId,
      ]).size,
    ).toBe(3);
    expect(
      deriveEscrowDeploymentIds(
        "55555555-5555-4555-8555-555555555555",
        p.creatorAddress,
      ).escrowContractId,
    ).not.toBe(derived.escrowContractId);

    const agreement = {
      id,
      network: Networks.TESTNET,
      role: "creator",
      status: "accepted",
      merchantName: "Studio Norte",
      title: "Brand Sprint",
      asset: TESTNET_ESCROW_PINS.usdcSac,
      principal: "20000000",
      feeBps: 30,
      fundedAmount: "0",
      heldAmount: "0",
      releasedAmount: "0",
      returnedAmount: "0",
      escrowFeesAmount: "0",
      shortfallAmount: "20000000",
      excessAmount: "0",
      termsHash: "a".repeat(64),
      creatorAddress: p.creatorAddress,
      clientAddress: p.clientAddress,
      resolverAddress: p.resolverAddress,
      createdAt: new Date().toISOString(),
      milestones: [
        {
          index: 0,
          title: "Stage 1",
          amount: "10000000",
          status: "pending",
          revisionAllowance: 1,
          revisionsUsed: 0,
          currentVersion: 0,
          settledReleased: "0",
          settledReturned: "0",
          settledFee: "0",
          recipients: [{ address: p.creatorAddress, bps: 10_000 }],
        },
        {
          index: 1,
          title: "Stage 2",
          amount: "10000000",
          status: "pending",
          revisionAllowance: 1,
          revisionsUsed: 0,
          currentVersion: 0,
          settledReleased: "0",
          settledReturned: "0",
          settledFee: "0",
          recipients: [{ address: p.creatorAddress, bps: 10_000 }],
        },
      ],
    };

    const mockRpc = buildMockRpc(p, agreement.milestones);
    mockRpc.getLedgerEntries.mockResolvedValueOnce({
      latestLedger: 6_360_000,
      entries: [
        {
          key: new Contract(derived.escrowContractId).getFootprint(),
          val: xdr.LedgerEntryData.contractData(
            new xdr.ContractDataEntry({
              ext: xdr.ExtensionPoint.v0(),
              contract: new Contract(derived.escrowContractId)
                .address()
                .toScAddress(),
              key: xdr.ScVal.scvLedgerKeyContractInstance(),
              durability: xdr.ContractDataDurability.persistent,
              val: xdr.ScVal.scvContractInstance(
                new xdr.ScContractInstance({
                  executable: xdr.ContractExecutable.contractExecutableWasm(
                    new xdr.Hash(
                      Buffer.from(
                        TESTNET_ESCROW_PINS.trustlessWorkV2Wasm,
                        "hex",
                      ),
                    ),
                  ),
                  storage: [],
                }),
              ),
            }),
          ),
          liveUntilLedgerSeq: 7_000_000,
        },
        {
          key: new Contract(derived.releaseRouteId).getFootprint(),
          val: xdr.LedgerEntryData.contractData(
            new xdr.ContractDataEntry({
              ext: xdr.ExtensionPoint.v0(),
              contract: new Contract(derived.releaseRouteId)
                .address()
                .toScAddress(),
              key: xdr.ScVal.scvLedgerKeyContractInstance(),
              durability: xdr.ContractDataDurability.persistent,
              val: xdr.ScVal.scvContractInstance(
                new xdr.ScContractInstance({
                  executable: xdr.ContractExecutable.contractExecutableWasm(
                    new xdr.Hash(
                      Buffer.from(TESTNET_ESCROW_PINS.releaseRouteWasm, "hex"),
                    ),
                  ),
                  storage: [],
                }),
              ),
            }),
          ),
          liveUntilLedgerSeq: 7_000_000,
        },
      ],
    });
    const progress = await inspectDeployProgress(
      mockRpc,
      agreement,
      p.feeAddress,
    );
    expect(progress.defaultFeeAddress).toBe(p.feeAddress);
    expect(progress.steps).toEqual({
      deploy_escrow: true,
      deploy_release: true,
      deploy_resolution: false,
      initialize_escrow: false,
    });

    await expect(
      prepareEscrowDeployStep(mockRpc, agreement, {
        actor: p.clientAddress,
        step: "deploy_escrow",
        feeAddress: p.feeAddress,
      }),
    ).rejects.toThrow(ProtectedEscrowError);

    await expect(
      prepareEscrowDeployStep(mockRpc, agreement, {
        actor: p.creatorAddress,
        step: "deploy_release",
        feeAddress: p.creatorAddress,
      }),
    ).rejects.toThrow(ProtectedEscrowError);

    for (const step of [
      "deploy_escrow",
      "deploy_release",
      "deploy_resolution",
      "initialize_escrow",
    ]) {
      const prepared = await prepareEscrowDeployStep(mockRpc, agreement, {
        actor: p.creatorAddress,
        step,
        feeAddress: p.feeAddress,
      });
      expect(prepared.novoFeeStroops).toBe("0");
      expect(
        verifySignedDeployEnvelope(prepared.xdr, {
          actor: p.creatorAddress,
          step,
          agreementId: id,
        }),
      ).toBe(prepared.txHash);
    }

    // Tampered WASM hash rejected
    const badDeploy = new TransactionBuilder(
      new Account(p.creatorAddress, "1"),
      { fee: "100", networkPassphrase: Networks.TESTNET },
    )
      .addOperation(
        Operation.createCustomContract({
          address: new Address(p.creatorAddress),
          wasmHash: Buffer.alloc(32, 0xaa),
          salt: derived.salts.escrow,
          constructorArgs: [],
        }),
      )
      .setTimeout(300)
      .build();
    expect(() =>
      verifySignedDeployEnvelope(badDeploy.toXDR(), {
        actor: p.creatorAddress,
        step: "deploy_escrow",
        agreementId: id,
      }),
    ).toThrow(ProtectedEscrowError);
  });
});
