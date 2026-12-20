import { describe, expect, test } from "vitest";
import {
  Account,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
} from "@stellar/stellar-sdk";
import {
  LOCK_RISK_DISCLOSURE,
  ProtectedEscrowError,
  TESTNET_ESCROW_PINS,
  prepareEscrowAction,
  verifyAgreementContracts,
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
});
