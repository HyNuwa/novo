import { describe, expect, test } from "vitest";
import {
  Address,
  Keypair,
  scValToNative,
  nativeToScVal,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { testStore } from "../../../packages/database/test/fixture.mjs";
import {
  buildMockRpc,
  makeParticipants,
} from "../../web/test/escrow-fixture.mjs";
import {
  TESTNET_ESCROW_PINS,
  prepareEscrowAction,
} from "../../web/lib/protected-escrow";
import { reconcileEscrow } from "../src/escrow-reconcile";

const { network, usdcSac: asset } = TESTNET_ESCROW_PINS;

function recoveryTest(name, run) {
  describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
    "escrow restart recovery",
    () => {
      const { pg, escrow } = testStore();

      async function setup() {
        const client = Keypair.random();
        const creator = Keypair.random();
        const resolver = Keypair.random();
        const p = {
          ...makeParticipants(),
          creatorAddress: creator.publicKey(),
          resolverAddress: resolver.publicKey(),
          clientAddress: client.publicKey(),
          escrowContractId: Address.contract(
            Keypair.random().rawPublicKey(),
          ).toString(),
        };
        const [{ id: creatorOwnerId }] =
          await pg`INSERT INTO workspace_accounts (network,address) VALUES (${network},${p.creatorAddress}) RETURNING id`;
        const milestones = ["40000000", "60000000"].map((amount, i) => ({
          title: "Stage " + i,
          amount,
          revisionAllowance: 1,
          criteria: [{ id: "work", label: "Work", requiredEvidence: "Link" }],
          recipients: [{ address: p.creatorAddress, bps: 10000 }],
        }));
        const { id: agreementId, termsHash } = await escrow.createDraft({
          network,
          creatorOwnerId,
          ...p,
          asset,
          merchantName: "Studio",
          title: "Design",
          principal: "100000000",
          feeBps: 30,
          recipientLabels: {},
          milestones,
        });
        await escrow.acceptTerms({
          agreementId,
          clientAddress: p.clientAddress,
          termsHash,
        });
        await escrow.bindContracts({ agreementId, creatorOwnerId, ...p });
        const view = () =>
          escrow.getAgreementForViewer({
            agreementId,
            viewerOwnerId: creatorOwnerId,
            viewerAddress: p.creatorAddress,
            nowSec: 2000n,
          });
        const rpc = buildMockRpc(p, milestones);
        const results = new Map();
        rpc.getTransaction = async (hash) =>
          results.get(hash) ?? {
            status: "NOT_FOUND",
            oldestLedgerCloseTime: 1,
          };
        async function attempt(input, signer = client) {
          const actor = signer.publicKey();
          const prepared = await prepareEscrowAction(rpc, await view(), {
            ...input,
            actor,
          });
          const tx = TransactionBuilder.fromXDR(prepared.xdr, network);
          tx.sign(signer);
          const txHash = prepared.txHash;
          await escrow.recordAttempt({
            network,
            agreementId,
            txHash,
            actorAddress: actor,
            action: input.action,
            milestoneIndex: input.milestoneIndex,
          });
          results.set(txHash, {
            status: "SUCCESS",
            txHash,
            ledger: 6300000 + results.size,
            envelopeXdr: xdr.TransactionEnvelope.fromXDR(tx.toXDR(), "base64"),
          });
          return txHash;
        }
        return {
          attempt,
          view,
          results,
          rpc,
          agreementId,
          p,
          resolver,
          creator,
        };
      }

      test(name, () => run({ setup, escrow, pg }));
    },
  );
}
recoveryTest(
  "repairs confirmed but unapplied funding and a dropped response exactly once",
  async ({ setup, escrow, pg }) => {
    const { attempt, view, rpc, agreementId } = await setup();
    const txHash = await attempt({ action: "fund", amount: 40000000n });
    await escrow.resolveAttempt({
      network,
      txHash,
      status: "confirmed",
      ledger: 6300000n,
    });
    await attempt({ action: "fund", amount: 60000000n });
    await reconcileEscrow(rpc, pg);
    expect(await escrow.listPendingAttempts(network, agreementId)).toEqual([]);
    expect(await view()).toMatchObject({
      status: "active",
      fundedAmount: "100000000",
      milestones: [{ status: "ready" }, { status: "ready" }],
    });
    await reconcileEscrow(rpc, pg);
    expect((await view()).fundedAmount).toBe("100000000");
  },
);
recoveryTest(
  "leaves delayed and expired observations pending, isolates wrong pins and finalizes only proven failure",
  async ({ setup, escrow, pg }) => {
    const { attempt, agreementId, results, rpc, view } = await setup();
    const old = await attempt({ action: "fund", amount: 10n });
    const delayed = await attempt({ action: "fund", amount: 20n });
    const failed = await attempt({ action: "fund", amount: 30n });
    const result = results.get(delayed);
    results.set(old, {
      status: "NOT_FOUND",
      oldestLedgerCloseTime: 2100000000,
    });
    results.delete(delayed);
    results.set(failed, { ...results.get(failed), status: "FAILED" });
    expect(await reconcileEscrow(rpc, pg)).toMatchObject({
      pending: 2,
      gaps: 1,
      failed: 1,
      confirmed: 0,
    });
    expect(await escrow.listPendingAttempts(network, agreementId)).toHaveLength(
      2,
    );
    results.set(delayed, result);
    rpc.getNetwork.mockResolvedValueOnce({ passphrase: "another network" });
    expect((await reconcileEscrow(rpc, pg)).gaps).toBeGreaterThan(0);
    expect((await view()).fundedAmount).toBe("0");
    await reconcileEscrow(rpc, pg);
    expect((await view()).fundedAmount).toBe("20");
    expect(
      await escrow.listPendingAttempts(network, agreementId),
    ).toMatchObject([{ txHash: old }]);
    expect(
      await escrow.resolveAttempt({
        network,
        txHash: failed,
        status: "confirmed",
        ledger: 6300002n,
      }),
    ).toBeUndefined();
  },
);
recoveryTest(
  "replays approval and dispute after confirmation without recreating private evidence",
  async ({ setup, escrow, pg }) => {
    const { attempt, agreementId, rpc, view, p } = await setup();
    await escrow.recordFunding({ agreementId, newFundedAmount: "100000000" });
    await escrow.submitDelivery({
      agreementId,
      milestoneIndex: 0,
      creatorAddress: p.creatorAddress,
      evidence: [{ criterionId: "work", reference: "private://design" }],
      submittedAtSec: 1000n,
    });
    const txHash = await attempt({ action: "approve", milestoneIndex: 0 });
    await escrow.resolveAttempt({
      network,
      txHash,
      status: "confirmed",
      ledger: 6300000n,
    });
    await attempt({
      action: "dispute",
      milestoneIndex: 1,
      reason: "Not delivered",
    });
    await reconcileEscrow(rpc, pg);
    await reconcileEscrow(rpc, pg);
    expect((await view()).milestones).toMatchObject([
      { status: "approved", currentVersion: 1 },
      {
        status: "disputed",
        disputeReason: "Not delivered",
        disputedBy: p.clientAddress,
      },
    ]);
    expect(await escrow.listPendingAttempts(network, agreementId)).toEqual([]);
  },
);
recoveryTest(
  "requires matching persistent route receipts for release and partial resolution",
  async ({ setup, escrow, pg }) => {
    const { attempt, agreementId, rpc, view, p, resolver } = await setup();
    await escrow.recordFunding({ agreementId, newFundedAmount: "100000000" });
    await escrow.submitDelivery({
      agreementId,
      milestoneIndex: 0,
      creatorAddress: p.creatorAddress,
      evidence: [{ criterionId: "work", reference: "private://design" }],
      submittedAtSec: 1000n,
    });
    await escrow.recordApproval({
      agreementId,
      milestoneIndex: 0,
      clientAddress: p.clientAddress,
    });
    await escrow.recordDispute({
      agreementId,
      milestoneIndex: 1,
      actorAddress: p.clientAddress,
      reason: "Late",
    });
    await escrow.recordFunding({ agreementId, newFundedAmount: "100000001" });
    const release = await attempt({ action: "release", milestoneIndex: 0 });
    const resolve = await attempt(
      {
        action: "resolve",
        milestoneIndex: 1,
        clientGross: 15000000n,
        teamGross: 45000000n,
      },
      resolver,
    );
    await escrow.resolveAttempt({
      network,
      txHash: release,
      status: "confirmed",
      ledger: 6300000n,
    });
    const read = rpc.getLedgerEntries.getMockImplementation();
    let credits = [1n];
    rpc.getLedgerEntries.mockImplementation(async (...keys) => {
      const response = await read(...keys);
      for (const key of keys) {
        const data = key.contractData;
        const tuple = scValToNative(data.key);
        if (!Array.isArray(tuple) || tuple[0] !== "Receipt") continue;
        const i = tuple[1];
        const route = Address.fromScAddress(data.contract).toString();
        if (route !== (i === 0 ? p.releaseRouteId : p.resolutionRouteId))
          continue;
        const fields =
          i === 0
            ? { net_amount: 39880000n, credits }
            : {
                client_gross: 15000000n,
                team_gross: 45000000n,
                team_net: 44865000n,
                credits: [44865000n],
              };
        const val = nativeToScVal(
          { ...fields, milestone_index: i, at: 1000n },
          {
            type: {
              milestone_index: ["symbol", "u32"],
              at: ["symbol", "u64"],
              credits: ["symbol", ["i128"]],
              net_amount: ["symbol", "i128"],
              client_gross: ["symbol", "i128"],
              team_gross: ["symbol", "i128"],
              team_net: ["symbol", "i128"],
            },
          },
        );
        response.entries.push({
          key,
          val: xdr.LedgerEntryData.contractData(
            new xdr.ContractDataEntry({
              ext: xdr.ExtensionPoint.v0(),
              contract: data.contract,
              key: data.key,
              durability: data.durability,
              val,
            }),
          ),
        });
      }
      return response;
    });
    await reconcileEscrow(rpc, pg);
    expect((await view()).milestones).toMatchObject([
      { status: "approved" },
      {
        status: "resolved",
        settledReturned: "14955000",
        settledReleased: "44865000",
        settledFee: "180000",
        settledTxHash: resolve,
        settledLedger: "6300001",
      },
    ]);
    credits = [39880000n];
    await reconcileEscrow(rpc, pg);
    await reconcileEscrow(rpc, pg);
    expect(await view()).toMatchObject({
      status: "needs_reconciliation",
      heldAmount: "1",
      milestones: [
        {
          status: "released",
          settledTxHash: release,
          settledReleased: "39880000",
          settledLedger: "6300000",
        },
        { status: "resolved" },
      ],
    });
    await attempt({ action: "withdraw_excess", amount: 1n }, resolver);
    await reconcileEscrow(rpc, pg);
    expect(await escrow.listPendingAttempts(network, agreementId)).toEqual([]);
    expect((await view()).status).toBe("needs_reconciliation");
  },
);
recoveryTest(
  "confirms an on-chain delivery without inventing a private submission",
  async ({ setup, escrow, pg }) => {
    const { attempt, agreementId, rpc, view, creator } = await setup();
    await escrow.recordFunding({ agreementId, newFundedAmount: "100000000" });
    await attempt(
      { action: "deliver", milestoneIndex: 0, evidenceRef: "hash:123" },
      creator,
    );
    await reconcileEscrow(rpc, pg);
    expect(await escrow.listPendingAttempts(network, agreementId)).toEqual([]);
    expect((await view()).milestones[0]).toMatchObject({
      status: "ready",
      currentVersion: 0,
      submissions: [],
    });
  },
);
recoveryTest(
  "checks bound contracts without pending attempts and reports substituted code",
  async ({ setup, pg }) => {
    const { rpc, view, p } = await setup();
    const wrong = buildMockRpc(p, (await view()).milestones, {
      escrowWasm: "ab".repeat(32),
    });
    const result = await reconcileEscrow(wrong, pg);
    expect(result.gaps).toBeGreaterThan(0);
    expect(wrong.getLedgerEntries).toHaveBeenCalled();
    await reconcileEscrow(rpc, pg);
    expect(rpc.getLedgerEntries).toHaveBeenCalled();
    expect((await view()).fundedAmount).toBe("0");
  },
);
recoveryTest(
  "never substitutes a different funding envelope or loses a later deposit after a retention gap",
  async ({ setup, escrow, pg }) => {
    const { attempt, view, rpc, agreementId, results } = await setup();
    const old = await attempt({ action: "fund", amount: 40000000n });
    const next = await attempt({ action: "fund", amount: 60000000n });
    const older = results.get(old);
    const newer = results.get(next);
    results.set(next, { ...newer, envelopeXdr: older.envelopeXdr });
    expect(await reconcileEscrow(rpc, pg)).toMatchObject({
      confirmed: 1,
      pending: 1,
      gaps: 1,
    });
    expect((await view()).fundedAmount).toBe("40000000");
    results.delete(old);
    results.set(next, newer);
    expect(await reconcileEscrow(rpc, pg)).toMatchObject({
      confirmed: 0,
      pending: 1,
      gaps: 1,
    });
    expect((await view()).fundedAmount).toBe("40000000");
    results.set(old, older);
    await Promise.all([reconcileEscrow(rpc, pg), reconcileEscrow(rpc, pg)]);
    expect(await escrow.listPendingAttempts(network, agreementId)).toEqual([]);
    expect((await view()).fundedAmount).toBe("100000000");
  },
);
