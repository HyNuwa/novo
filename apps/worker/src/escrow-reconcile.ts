import {
  calculateProtectedRelease,
  calculateProtectedResolution,
} from "@novo/domain";
import {
  escrowRecoveryQueue,
  protectedEscrowStore,
  type EscrowAgreementView,
  type EscrowAttemptRecord,
} from "@novo/database/escrow";
import {
  Address,
  nativeToScVal,
  xdr,
  Transaction,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import type { Sql } from "postgres";
import {
  getActiveEscrowPins,
  bindingFromView,
  expectedTargetForAction,
  verifyAgreementContracts,
  verifySignedEscrowEnvelope,
} from "../../web/lib/protected-escrow.ts";

type Reader = Pick<
  rpc.Server,
  "getNetwork" | "getTransaction" | "getLedgerEntries"
>;

function requireProof(valid: unknown): asserts valid {
  if (!valid) throw new Error("Inconsistent escrow observation");
}

function invocation(
  view: EscrowAgreementView,
  a: EscrowAttemptRecord,
  result:
    | rpc.Api.GetSuccessfulTransactionResponse
    | rpc.Api.GetFailedTransactionResponse,
) {
  const envelope = result.envelopeXdr.toXDR("base64");
  const hash = verifySignedEscrowEnvelope(envelope, {
    actor: a.actorAddress,
    ...expectedTargetForAction(view, a.action),
  });
  requireProof(
    hash === a.txHash &&
      result.txHash === hash &&
      (a.ledger === undefined || a.ledger === BigInt(result.ledger)),
  );
  const { network } = getActiveEscrowPins();
  const tx = new Transaction(envelope, network);
  const op = tx.operations[0];
  requireProof(
    op?.type === "invokeHostFunction" &&
      op.func.type === "hostFunctionTypeInvokeContract" &&
      (!op.source || op.source === a.actorAddress),
  );
  return op.func.invokeContract.args.map(
    (arg) => scValToNative(arg) as unknown,
  );
}

function receiptKey(route: string, index: number) {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(route).toScAddress(),
      durability: xdr.ContractDataDurability.persistent,
      key: xdr.ScVal.scvVec([
        nativeToScVal("Receipt", { type: "symbol" }),
        nativeToScVal(index, { type: "u32" }),
      ]),
    }),
  );
}

type Receipt = {
  milestone_index: number;
  team_gross?: bigint;
  client_gross?: bigint;
  net_amount?: bigint;
  team_net?: bigint;
  credits: bigint[];
};

function verifiedCredits(
  receipt: Receipt,
  expected: readonly { address: string; amount: bigint }[],
) {
  requireProof(
    Array.isArray(receipt.credits) &&
      receipt.credits.length === expected.length,
  );
  return expected.map(({ address, amount }, index) => {
    requireProof(amount === receipt.credits[index]);
    return { address, amount: String(amount) };
  });
}
type Observation = {
  a: EscrowAttemptRecord;
  result: rpc.Api.GetSuccessfulTransactionResponse;
  args: unknown[];
};

async function projectMilestone(
  receipts: Map<string, Receipt>,
  store: ReturnType<typeof protectedEscrowStore>,
  view: EscrowAgreementView,
  { a, args, result }: Observation,
) {
  const { agreementId, milestoneIndex, actorAddress, txHash } = a;
  const [first, second, third] = args;
  if (a.action === "withdraw_excess") {
    requireProof(
      actorAddress === view.resolverAddress &&
        args.length === 1 &&
        typeof first === "bigint" &&
        first > 0n &&
        first <= BigInt(view.excessAmount) &&
        view.milestones.every(
          (m) => m.status === "resolved" || m.status === "released",
        ),
    );
    // The current schema records the transaction, not a separate excess credit.
    return;
  }
  const ms = view.milestones.find((m) => m.index === milestoneIndex);
  requireProof(ms && milestoneIndex !== undefined);
  const key = { agreementId, milestoneIndex };
  switch (a.action) {
    case "deliver": {
      requireProof(
        args.length === 2 &&
          second === actorAddress &&
          actorAddress === view.creatorAddress &&
          Array.isArray(first) &&
          first.length === 1,
      );
      const update = first[0];
      requireProof(
        update?.milestone_index === milestoneIndex &&
          update.new_status === "Delivered",
      );
      // Private evidence is submitted separately; a chain reference is not a submission.
      return;
    }
    case "approve":
      requireProof(
        args.length === 2 &&
          Array.isArray(first) &&
          first.length === 1 &&
          first[0] === milestoneIndex &&
          second === actorAddress &&
          actorAddress === view.clientAddress,
      );
      if (!["approved", "released", "disputed", "resolved"].includes(ms.status))
        await store.recordApproval({ ...key, clientAddress: actorAddress });
      return;
    case "dispute":
      requireProof(
        args.length === 3 &&
          first === actorAddress &&
          (actorAddress === view.clientAddress ||
            actorAddress === view.creatorAddress) &&
          Array.isArray(second) &&
          second.length === 1 &&
          second[0] === milestoneIndex &&
          typeof third === "string",
      );
      if (!["disputed", "resolved"].includes(ms.status))
        await store.recordDispute({ ...key, actorAddress, reason: third });
      return;
    case "release":
    case "resolve": {
      const release = a.action === "release";
      const role = release ? view.clientAddress : view.resolverAddress;
      requireProof(
        first === milestoneIndex && role === actorAddress && ms.recipients,
      );
      const route = expectedTargetForAction(view, a.action).contractId;
      const receipt = receipts.get(
        receiptKey(route, milestoneIndex).toXDR("base64"),
      );
      requireProof(receipt && receipt.milestone_index === milestoneIndex);
      const gross = BigInt(ms.amount);
      const recipients = ms.recipients.map((r) => ({
        address: r.address,
        bps: BigInt(r.bps),
      }));
      const settled = { ...key, txHash, ledger: BigInt(result.ledger) };
      if (ms.settledTxHash) {
        requireProof(
          ms.settledTxHash === txHash &&
            ms.settledLedger === String(result.ledger) &&
            ms.status === (release ? "released" : "resolved"),
        );
        return;
      }
      const { feeBps } = getActiveEscrowPins();
      if (release) {
        const b = calculateProtectedRelease(gross, feeBps, recipients);
        requireProof(
          args.length === 2 &&
            second === b.teamNet &&
            receipt.net_amount === b.teamNet,
        );
        await store.recordRelease({
          ...settled,
          releasedAmount: String(b.teamNet),
          escrowFee: String(b.escrowFee),
          credits: verifiedCredits(receipt, b.credits),
        });
      } else {
        requireProof(
          args.length === 4 &&
            typeof second === "bigint" &&
            typeof third === "bigint" &&
            receipt.client_gross === second &&
            receipt.team_gross === third,
        );
        const b = calculateProtectedResolution(
          gross,
          second,
          third,
          feeBps,
          recipients,
        );
        requireProof(receipt.team_net === b.teamNet && args[3] === b.teamNet);
        await store.recordResolution({
          ...settled,
          resolverAddress: actorAddress,
          teamReleasedAmount: String(b.teamNet),
          clientReturnedAmount: String(b.clientNet),
          escrowFee: String(b.totalFee),
          credits: verifiedCredits(receipt, b.teamCredits),
        });
      }
      return;
    }
    default:
      throw new Error("Unsupported escrow action");
  }
}

// Fetch pins and both route receipts at the same ledger.
async function snapshot(server: Reader, view: EscrowAgreementView) {
  const binding = bindingFromView(view);
  const keys = view.milestones.flatMap((m) => [
    receiptKey(binding.releaseRouteId, m.index),
    receiptKey(binding.resolutionRouteId, m.index),
  ]);
  const receipts = new Map<string, Receipt>();
  const ids = new Set(keys.map((key) => key.toXDR("base64")));
  const pin = await verifyAgreementContracts(
    {
      getNetwork: () => server.getNetwork(),
      async getLedgerEntries(...pins) {
        const res = await server.getLedgerEntries(...pins, ...keys);
        for (const entry of res.entries) {
          const id = entry.key.toXDR("base64");
          if (entry.val.type === "contractData" && ids.has(id)) {
            receipts.set(
              id,
              scValToNative(entry.val.contractData.val) as Receipt,
            );
          }
        }
        return res;
      },
    },
    binding,
  );

  return { ledger: pin.ledger, receipts };
}

type Summary = {
  checked: number;
  confirmed: number;
  failed: number;
  pending: number;
  gaps: number;
};

async function observe(
  server: Reader,
  store: ReturnType<typeof protectedEscrowStore>,
  view: EscrowAgreementView,
  attempts: EscrowAttemptRecord[],
  ledger: number,
  summary: Summary,
) {
  const { network } = getActiveEscrowPins();
  const successes: Observation[] = [];
  for (const a of attempts) {
    try {
      const result = await server.getTransaction(a.txHash);
      if (result.status === "NOT_FOUND") {
        if (
          a.status === "confirmed" ||
          a.createdAt.getTime() < result.oldestLedgerCloseTime * 1000
        )
          summary.gaps++;
        continue;
      }
      requireProof(result.ledger <= ledger && result.ledger > 0);
      const args = invocation(view, a, result);
      if (result.status === "FAILED") {
        requireProof(a.status === "pending");
        if (
          await store.resolveAttempt({
            network,
            txHash: a.txHash,
            status: "failed",
            ledger: BigInt(result.ledger),
          })
        ) {
          summary.failed++;
          summary.pending--;
        }
        continue;
      }
      requireProof(result.status === "SUCCESS");
      if (a.action === "fund") {
        const [actor, , amount] = args;
        requireProof(
          args.length === 3 &&
            actor === view.clientAddress &&
            actor === a.actorAddress &&
            typeof amount === "bigint" &&
            amount > 0n,
        );
      }
      successes.push({ a, result, args });
    } catch {
      summary.gaps++;
    }
  }
  successes.sort(
    (x, y) =>
      x.result.ledger - y.result.ledger ||
      x.result.applicationOrder - y.result.applicationOrder,
  );

  return successes;
}

// Funding is an absolute total, not a delta. If a previously confirmed deposit
// cannot be replayed, defer new deposits rather than publishing a partial sum.
async function projectFunding(
  store: ReturnType<typeof protectedEscrowStore>,
  view: EscrowAgreementView,
  attempts: EscrowAttemptRecord[],
  observations: Observation[],
) {
  const deposits = observations.filter((o) => o.a.action === "fund");
  const confirmed = attempts.filter(
    (a) => a.action === "fund" && a.status === "confirmed",
  );
  if (
    deposits.filter((o) => o.a.status === "confirmed").length !==
    confirmed.length
  )
    return false;
  const total = deposits.reduce(
    (sum, o) => sum + BigInt(o.args[2] as bigint),
    0n,
  );
  if (total > BigInt(view.fundedAmount))
    await store.recordFunding({
      agreementId: view.id,
      newFundedAmount: String(total),
    });
  return true;
}

export async function reconcileEscrow(server: Reader, db: Sql) {
  const { network, feeBps } = getActiveEscrowPins();
  const store = protectedEscrowStore(db);

  const queue = await escrowRecoveryQueue(db, network);
  const summary = { checked: 0, confirmed: 0, failed: 0, pending: 0, gaps: 0 };
  for (const { agreementId, attempts, viewerAddress, viewerOwnerId } of queue) {
    summary.pending += attempts.filter((a) => a.status === "pending").length;
    try {
      const read = async () => {
        const view = await store.getAgreementForViewer({
          agreementId,
          viewerAddress,
          viewerOwnerId,
          nowSec: BigInt(Math.floor(Date.now() / 1000)),
        });
        requireProof(
          view && view.network === network && BigInt(view.feeBps) === feeBps,
        );
        return view;
      };
      const view = await read();

      const { ledger, receipts } = await snapshot(server, view);
      summary.checked++;
      if (view.status === "needs_reconciliation") summary.gaps++;
      // Receipts alone do not identify the submitting transaction or ledger.
      for (const m of view.milestones) {
        for (const action of ["release", "resolve"] as const) {
          const route = expectedTargetForAction(view, action).contractId;
          const exists = receipts.has(
            receiptKey(route, m.index).toXDR("base64"),
          );
          const applied =
            m.status === (action === "release" ? "released" : "resolved");
          if (
            exists !== applied &&
            !attempts.some(
              (a) => a.action === action && a.milestoneIndex === m.index,
            )
          )
            summary.gaps++;
        }
      }

      const successes = await observe(
        server,
        store,
        view,
        attempts,
        ledger,
        summary,
      );
      const fundingComplete = await projectFunding(
        store,
        view,
        attempts,
        successes,
      );
      for (const { a, result, args } of successes) {
        try {
          if (a.action === "fund") {
            if (!fundingComplete) continue;
          } else {
            await projectMilestone(receipts, store, await read(), {
              a,
              result,
              args,
            });
          }
          if (a.status === "pending") {
            if (
              await store.resolveAttempt({
                network,
                txHash: a.txHash,
                status: "confirmed",
                ledger: BigInt(result.ledger),
              })
            ) {
              summary.confirmed++;
              summary.pending--;
            }
          }
        } catch {
          summary.gaps++;
        }
      }
    } catch {
      summary.gaps++;
    }
  }
  return summary;
}
