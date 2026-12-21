import postgres, { type Sql } from "postgres";

const REVIEW_WINDOW_SECONDS = 604_800n;
const TOTAL_BPS = 10_000n;

export type AgreementStatus =
  | "draft"
  | "accepted"
  | "awaiting_funding"
  | "active"
  | "needs_reconciliation"
  | "closed";

export type StoredMilestoneStatus =
  | "pending"
  | "ready"
  | "review"
  | "changes"
  | "approved"
  | "released"
  | "disputed"
  | "resolved";

export type EffectiveMilestoneStatus = StoredMilestoneStatus | "overdue";

export type EscrowViewerRole =
  "creator" | "client" | "collaborator" | "resolver";

export type EscrowAttemptAction =
  | "fund"
  | "deliver"
  | "approve"
  | "release"
  | "dispute"
  | "resolve"
  | "withdraw_excess";

export type EscrowAttemptStatus = "pending" | "confirmed" | "failed";

export type EscrowCriterion = {
  id: string;
  label: string;
  requiredEvidence: string;
};

export type EscrowRecipient = {
  address: string;
  bps: number;
};

export type EscrowEvidenceItem = {
  criterionId: string;
  reference: string;
};

export type EscrowCredit = {
  address: string;
  amount: string;
};

export type CreateEscrowDraftInput = {
  network: string;
  creatorOwnerId: string;
  creatorAddress: string;
  clientAddress: string;
  resolverAddress: string;
  asset: string;
  merchantName: string;
  title: string;
  principal: string;
  feeBps: number;
  recipientLabels: Record<string, string>;
  milestones: {
    title: string;
    amount: string;
    revisionAllowance: number;
    criteria: EscrowCriterion[];
    recipients: EscrowRecipient[];
  }[];
};

export type EscrowSubmissionView = {
  version: number;
  submittedBy: string;
  evidence: EscrowEvidenceItem[];
  submittedAt: string;
};

export type EscrowFeedbackView = {
  targetVersion: number;
  requestedBy: string;
  unmetCriteria: string[];
  reason: string;
  requestedAt: string;
};

export type EscrowMilestoneView = {
  index: number;
  title: string;
  amount: string;
  status: EffectiveMilestoneStatus;
  revisionAllowance: number;
  revisionsUsed: number;
  currentVersion: number;
  settledReleased: string;
  settledReturned: string;
  settledFee: string;
  reviewDeadline?: string;
  criteria?: EscrowCriterion[];
  recipients?: EscrowRecipient[];
  ownBps?: number;
  ownCredit?: string;
  settledCredits?: EscrowCredit[];
  settledTxHash?: string;
  settledLedger?: string;
  disputedBy?: string;
  disputeReason?: string;
  submissions?: EscrowSubmissionView[];
  feedback?: EscrowFeedbackView[];
  evidencePurged?: boolean;
  hasLockedDelivery?: boolean;
  deliveryPreview?: string;
  unlockedDelivery?: { url: string; note?: string };
};

export type EscrowAgreementView = {
  id: string;
  network: string;
  role: EscrowViewerRole;
  status: AgreementStatus;
  merchantName: string;
  title: string;
  asset: string;
  principal: string;
  feeBps: number;
  fundedAmount: string;
  heldAmount: string;
  releasedAmount: string;
  returnedAmount: string;
  escrowFeesAmount: string;
  shortfallAmount: string;
  excessAmount: string;
  termsHash: string;
  creatorAddress?: string;
  clientAddress?: string;
  resolverAddress?: string;
  adminAddress?: string;
  feeAddress?: string;
  escrowContractId?: string;
  releaseRouteId?: string;
  resolutionRouteId?: string;
  recipientLabels?: Record<string, string>;
  createdAt: string;
  milestones: EscrowMilestoneView[];
};

export type EscrowAttemptRecord = {
  network: string;
  agreementId: string;
  milestoneIndex?: number;
  action: EscrowAttemptAction;
  txHash: string;
  actorAddress: string;
  status: EscrowAttemptStatus;
  ledger?: bigint;
  createdAt: Date;
  updatedAt: Date;
};

type RawAgreementRow = {
  id: string;
  network: string;
  creator_owner_id: string;
  creator_address: string;
  client_address: string;
  resolver_address: string;
  admin_address: string | null;
  fee_address: string | null;
  asset: string;
  merchant_name: string;
  title: string;
  principal: string;
  fee_bps: number;
  funded_amount: string;
  status: AgreementStatus;
  terms_hash: string;
  escrow_contract_id: string | null;
  release_route_id: string | null;
  resolution_route_id: string | null;
  recipient_labels: unknown;
  accepted_at: Date | string | null;
  created_at: Date | string;
};

type RawMilestoneRow = {
  agreement_id: string;
  milestone_index: number;
  title: string;
  amount: string;
  revision_allowance: number;
  revisions_used: number;
  criteria: unknown;
  recipients: unknown;
  status: StoredMilestoneStatus;
  current_version: number;
  review_deadline: string | number | bigint | null;
  approved_at: Date | string | null;
  disputed_by: string | null;
  dispute_reason: string | null;
  disputed_at: Date | string | null;
  settled_released: string;
  settled_returned: string;
  settled_fee: string;
  settled_credits: unknown;
  settled_tx_hash: string | null;
  settled_ledger: string | number | bigint | null;
  evidence_purged_at: Date | string | null;
  delivery_preview: string | null;
  delivery_url: string | null;
  delivery_note: string | null;
};

type RawSubmissionRow = {
  agreement_id: string;
  milestone_index: number;
  version: number;
  submitted_by: string;
  evidence: unknown;
  submitted_at: string | number | bigint;
};

type RawFeedbackRow = {
  agreement_id: string;
  milestone_index: number;
  target_version: number;
  requested_by: string;
  unmet_criteria: unknown;
  reason: string;
  requested_at: string | number | bigint;
};

type RawAttemptRow = {
  network: string;
  agreement_id: string;
  milestone_index: number | null;
  action: EscrowAttemptAction;
  tx_hash: string;
  actor_address: string;
  status: EscrowAttemptStatus;
  ledger: string | number | bigint | null;
  created_at: Date | string;
  updated_at: Date | string;
};

export type ProtectedEscrowStore = {
  createDraft(
    input: CreateEscrowDraftInput,
  ): Promise<{ id: string; termsHash: string }>;
  acceptTerms(input: {
    agreementId: string;
    clientAddress: string;
    termsHash: string;
  }): Promise<void>;
  bindContracts(input: {
    agreementId: string;
    creatorOwnerId: string;
    escrowContractId: string;
    releaseRouteId: string;
    resolutionRouteId: string;
    adminAddress: string;
    feeAddress: string;
  }): Promise<void>;
  recordFunding(input: {
    agreementId: string;
    newFundedAmount: string;
  }): Promise<{ status: AgreementStatus; fundedAmount: string }>;
  submitDelivery(input: {
    agreementId: string;
    milestoneIndex: number;
    creatorAddress: string;
    evidence: EscrowEvidenceItem[];
    submittedAtSec: bigint;
    lockedDeliveryUrl?: string;
    lockedDeliveryPreview?: string;
    lockedDeliveryNote?: string;
  }): Promise<{ version: number; reviewDeadline: bigint }>;
  requestRevision(input: {
    agreementId: string;
    milestoneIndex: number;
    clientAddress: string;
    targetVersion: number;
    unmetCriteria: string[];
    reason: string;
    nowSec: bigint;
  }): Promise<{ revisionsUsed: number; remainingRounds: number }>;
  recordApproval(input: {
    agreementId: string;
    milestoneIndex: number;
    clientAddress: string;
  }): Promise<void>;
  recordRelease(input: {
    agreementId: string;
    milestoneIndex: number;
    releasedAmount: string;
    escrowFee: string;
    credits: EscrowCredit[];
    txHash: string;
    ledger: bigint;
  }): Promise<{ agreementStatus: AgreementStatus }>;
  recordDispute(input: {
    agreementId: string;
    milestoneIndex: number;
    actorAddress: string;
    reason: string;
  }): Promise<void>;
  recordResolution(input: {
    agreementId: string;
    milestoneIndex: number;
    resolverAddress: string;
    teamReleasedAmount: string;
    clientReturnedAmount: string;
    escrowFee: string;
    credits: EscrowCredit[];
    txHash: string;
    ledger: bigint;
  }): Promise<{ agreementStatus: AgreementStatus }>;
  purgeResolvedEvidence(input: {
    agreementId: string;
    milestoneIndex: number;
    actorAddress: string;
  }): Promise<{ deletedSubmissions: number; deletedFeedback: number }>;
  recordAttempt(input: {
    network: string;
    agreementId: string;
    milestoneIndex?: number;
    action: EscrowAttemptAction;
    txHash: string;
    actorAddress: string;
  }): Promise<EscrowAttemptRecord>;
  resolveAttempt(input: {
    network: string;
    txHash: string;
    status: "confirmed" | "failed";
    ledger?: bigint;
  }): Promise<EscrowAttemptRecord | undefined>;
  listPendingAttempts(
    network: string,
    agreementId?: string,
  ): Promise<EscrowAttemptRecord[]>;
  getAgreementForViewer(input: {
    agreementId: string;
    viewerAddress: string;
    viewerOwnerId: string;
    nowSec: bigint;
  }): Promise<EscrowAgreementView | undefined>;
  listAgreementsForViewer(input: {
    network: string;
    viewerAddress: string;
    viewerOwnerId: string;
    nowSec: bigint;
  }): Promise<EscrowAgreementView[]>;
  getHeldInEscrowTotal(network: string, viewerAddress: string): Promise<string>;
};

const POSITIVE_INT_RE = /^[1-9]\d*$/;
const NONNEG_INT_RE = /^(?:0|[1-9]\d*)$/;

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value === "string") {
    return JSON.parse(value) as T;
  }
  return (value ?? fallback) as T;
}

function effectiveStatus(
  status: StoredMilestoneStatus,
  deadline: string | number | bigint | null,
  nowSec: bigint,
): EffectiveMilestoneStatus {
  if (status === "review" && deadline !== null && nowSec >= BigInt(deadline)) {
    return "overdue";
  }
  return status;
}

function validatePositiveSplit(
  netAmount: bigint,
  recipients: EscrowRecipient[],
): void {
  if (netAmount <= 0n) throw new Error("Net payout must be positive");
  let remainder = netAmount;
  const parts = recipients.map((r) => {
    const share = BigInt(r.bps);
    const amount =
      (netAmount / TOTAL_BPS) * share +
      ((netAmount % TOTAL_BPS) * share) / TOTAL_BPS;
    remainder -= amount;
    return amount;
  });
  if (parts[0] !== undefined) parts[0] += remainder;
  if (parts.some((p) => p <= 0n)) {
    throw new Error("Nonpositive credit");
  }
}

async function computeTermsHash(
  input: CreateEscrowDraftInput,
): Promise<string> {
  const canonical = {
    network: input.network,
    creatorAddress: input.creatorAddress.trim(),
    clientAddress: input.clientAddress.trim(),
    resolverAddress: input.resolverAddress.trim(),
    asset: input.asset.trim(),
    merchantName: input.merchantName.trim(),
    title: input.title.trim(),
    principal: input.principal,
    feeBps: input.feeBps,
    milestones: input.milestones.map((ms) => ({
      title: ms.title.trim(),
      amount: ms.amount,
      revisionAllowance: ms.revisionAllowance,
      criteria: ms.criteria.map((c) => ({
        id: c.id.trim(),
        label: c.label.trim(),
        requiredEvidence: c.requiredEvidence.trim(),
      })),
      recipients: ms.recipients.map((r) => ({
        address: r.address.trim(),
        bps: r.bps,
      })),
    })),
  };
  const encoded = new TextEncoder().encode(JSON.stringify(canonical));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoded));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

function validateDraft(input: CreateEscrowDraftInput): void {
  if (
    !input.network.trim() ||
    !input.merchantName.trim() ||
    !input.title.trim() ||
    !input.asset.trim()
  ) {
    throw new Error("Missing agreement fields");
  }
  if (!POSITIVE_INT_RE.test(input.principal)) {
    throw new Error("Principal must be a positive integer string");
  }
  if (
    !Number.isInteger(input.feeBps) ||
    input.feeBps < 0 ||
    input.feeBps >= 10_000
  ) {
    throw new Error("Invalid escrow fee basis points");
  }
  const core = [
    input.creatorAddress.trim(),
    input.clientAddress.trim(),
    input.resolverAddress.trim(),
    input.asset.trim(),
  ];
  if (core.some((v) => !v) || new Set(core).size !== core.length) {
    throw new Error("Agreement roles and asset must be distinct");
  }
  if (input.milestones.length < 2 || input.milestones.length > 16) {
    throw new Error("Protected agreements require 2 to 16 milestones");
  }

  let sum = 0n;
  for (const ms of input.milestones) {
    if (!ms.title.trim() || !POSITIVE_INT_RE.test(ms.amount)) {
      throw new Error("Milestone title and positive amount required");
    }
    if (!Number.isInteger(ms.revisionAllowance) || ms.revisionAllowance < 0) {
      throw new Error("Invalid revision allowance");
    }
    if (ms.criteria.length === 0 || ms.criteria.length > 16) {
      throw new Error("Each milestone requires 1 to 16 criteria");
    }
    const seenCriteria = new Set<string>();
    for (const c of ms.criteria) {
      const id = c.id.trim();
      if (
        !id ||
        seenCriteria.has(id) ||
        !c.label.trim() ||
        !c.requiredEvidence.trim()
      ) {
        throw new Error("Invalid milestone criterion");
      }
      seenCriteria.add(id);
    }
    if (ms.recipients.length === 0 || ms.recipients.length > 16) {
      throw new Error("Each milestone requires 1 to 16 recipients");
    }
    const seenRecipients = new Set<string>();
    let bpsSum = 0;
    for (const r of ms.recipients) {
      const addr = r.address.trim();
      if (
        !addr ||
        seenRecipients.has(addr) ||
        addr === input.clientAddress.trim() ||
        addr === input.resolverAddress.trim() ||
        addr === input.asset.trim() ||
        !Number.isInteger(r.bps) ||
        r.bps <= 0
      ) {
        throw new Error("Invalid milestone recipient");
      }
      seenRecipients.add(addr);
      bpsSum += r.bps;
    }
    if (bpsSum !== 10_000) {
      throw new Error("Milestone shares must total 10,000 basis points");
    }
    const amountBig = BigInt(ms.amount);
    const fee = (amountBig * BigInt(input.feeBps)) / TOTAL_BPS;
    validatePositiveSplit(amountBig - fee, ms.recipients);
    sum += amountBig;
  }

  if (sum !== BigInt(input.principal)) {
    throw new Error("Milestone amounts must equal principal");
  }
}

function mapAttempt(row: RawAttemptRow): EscrowAttemptRecord {
  const rec: EscrowAttemptRecord = {
    network: row.network,
    agreementId: row.agreement_id,
    action: row.action,
    txHash: row.tx_hash,
    actorAddress: row.actor_address,
    status: row.status,
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
  if (row.milestone_index !== null) rec.milestoneIndex = row.milestone_index;
  if (row.ledger !== null) rec.ledger = BigInt(row.ledger);
  return rec;
}

function computeAggregateAmounts(
  principalStr: string,
  fundedStr: string,
  milestones: RawMilestoneRow[],
) {
  const principal = BigInt(principalStr);
  const funded = BigInt(fundedStr);
  let released = 0n;
  let returned = 0n;
  let fees = 0n;
  let allTerminal = milestones.length > 0;
  for (const ms of milestones) {
    released += BigInt(ms.settled_released);
    returned += BigInt(ms.settled_returned);
    fees += BigInt(ms.settled_fee);
    if (ms.status !== "released" && ms.status !== "resolved") {
      allTerminal = false;
    }
  }
  const distributed = released + returned + fees;
  const held = funded > distributed ? funded - distributed : 0n;
  const shortfall = principal > funded ? principal - funded : 0n;
  const excess = funded > principal ? funded - principal : 0n;
  const canClose =
    allTerminal &&
    excess === 0n &&
    funded === principal &&
    distributed === funded;
  const needsReconciliation =
    excess > 0n || distributed > funded || (allTerminal && held > 0n);
  return {
    held,
    released,
    returned,
    fees,
    shortfall,
    excess,
    canClose,
    needsReconciliation,
  };
}

function projectAgreement(
  agreement: RawAgreementRow,
  milestones: RawMilestoneRow[],
  submissions: RawSubmissionRow[],
  feedback: RawFeedbackRow[],
  viewerAddress: string,
  viewerOwnerId: string,
  nowSec: bigint,
): EscrowAgreementView | undefined {
  let role: EscrowViewerRole | undefined;
  if (
    agreement.creator_owner_id === viewerOwnerId &&
    agreement.creator_address === viewerAddress
  ) {
    role = "creator";
  } else if (agreement.client_address === viewerAddress) {
    role = "client";
  } else if (agreement.resolver_address === viewerAddress) {
    const hasContest = milestones.some(
      (m) => m.status === "disputed" || m.status === "resolved",
    );
    if (!hasContest) return undefined;
    role = "resolver";
  } else {
    const isRecipient = milestones.some((m) =>
      parseJson<EscrowRecipient[]>(m.recipients, []).some(
        (r) => r.address === viewerAddress,
      ),
    );
    if (!isRecipient) return undefined;
    role = "collaborator";
  }

  const agg = computeAggregateAmounts(
    agreement.principal,
    agreement.funded_amount,
    milestones,
  );
  const subsByMs = new Map<number, RawSubmissionRow[]>();
  for (const s of submissions) {
    const list = subsByMs.get(s.milestone_index) ?? [];
    list.push(s);
    subsByMs.set(s.milestone_index, list);
  }
  const fbByMs = new Map<number, RawFeedbackRow[]>();
  for (const f of feedback) {
    const list = fbByMs.get(f.milestone_index) ?? [];
    list.push(f);
    fbByMs.set(f.milestone_index, list);
  }

  const visibleMilestones: EscrowMilestoneView[] = [];
  for (const ms of milestones) {
    const recipients = parseJson<EscrowRecipient[]>(ms.recipients, []);
    const criteria = parseJson<EscrowCriterion[]>(ms.criteria, []);
    const settledCredits =
      ms.settled_credits !== null
        ? parseJson<EscrowCredit[]>(ms.settled_credits, [])
        : undefined;
    const effStatus = effectiveStatus(ms.status, ms.review_deadline, nowSec);

    if (role === "resolver") {
      if (ms.status !== "disputed" && ms.status !== "resolved") continue;
    }
    if (role === "collaborator") {
      const own = recipients.find((r) => r.address === viewerAddress);
      if (!own) continue;
      const ownSettled = settledCredits?.find(
        (c) => c.address === viewerAddress,
      );
      const item: EscrowMilestoneView = {
        index: ms.milestone_index,
        title: ms.title,
        amount: ms.amount,
        status: effStatus,
        revisionAllowance: ms.revision_allowance,
        revisionsUsed: ms.revisions_used,
        currentVersion: ms.current_version,
        settledReleased: ms.settled_released,
        settledReturned: ms.settled_returned,
        settledFee: ms.settled_fee,
        ownBps: own.bps,
        ownCredit: ownSettled?.amount ?? "0",
      };
      if (ms.review_deadline !== null) {
        item.reviewDeadline = BigInt(ms.review_deadline).toString();
      }
      if (ms.settled_tx_hash !== null) item.settledTxHash = ms.settled_tx_hash;
      if (ms.settled_ledger !== null) {
        item.settledLedger = BigInt(ms.settled_ledger).toString();
      }
      visibleMilestones.push(item);
      continue;
    }

    const view: EscrowMilestoneView = {
      index: ms.milestone_index,
      title: ms.title,
      amount: ms.amount,
      status: effStatus,
      revisionAllowance: ms.revision_allowance,
      revisionsUsed: ms.revisions_used,
      currentVersion: ms.current_version,
      settledReleased: ms.settled_released,
      settledReturned: ms.settled_returned,
      settledFee: ms.settled_fee,
      criteria,
      recipients,
      submissions: (subsByMs.get(ms.milestone_index) ?? []).map((s) => ({
        version: s.version,
        submittedBy: s.submitted_by,
        evidence: parseJson<EscrowEvidenceItem[]>(s.evidence, []),
        submittedAt: BigInt(s.submitted_at).toString(),
      })),
      feedback: (fbByMs.get(ms.milestone_index) ?? []).map((f) => ({
        targetVersion: f.target_version,
        requestedBy: f.requested_by,
        unmetCriteria: parseJson<string[]>(f.unmet_criteria, []),
        reason: f.reason,
        requestedAt: BigInt(f.requested_at).toString(),
      })),
    };
    if (ms.review_deadline !== null) {
      view.reviewDeadline = BigInt(ms.review_deadline).toString();
    }
    if (settledCredits !== undefined) view.settledCredits = settledCredits;
    if (ms.settled_tx_hash !== null) view.settledTxHash = ms.settled_tx_hash;
    if (ms.settled_ledger !== null) {
      view.settledLedger = BigInt(ms.settled_ledger).toString();
    }
    if (ms.disputed_by !== null) view.disputedBy = ms.disputed_by;
    if (ms.dispute_reason !== null) view.disputeReason = ms.dispute_reason;
    if (ms.evidence_purged_at !== null) view.evidencePurged = true;
    if (ms.delivery_url !== null) {
      view.hasLockedDelivery = true;
      if (ms.delivery_preview !== null) {
        view.deliveryPreview = ms.delivery_preview;
      }
      const clientUnlocked =
        role === "client" &&
        (ms.status === "released" ||
          (ms.status === "resolved" && BigInt(ms.settled_released) > 0n));
      if (role === "creator" || clientUnlocked) {
        const unlocked: { url: string; note?: string } = {
          url: ms.delivery_url,
        };
        if (ms.delivery_note !== null) unlocked.note = ms.delivery_note;
        view.unlockedDelivery = unlocked;
      }
    }
    visibleMilestones.push(view);
  }

  const out: EscrowAgreementView = {
    id: agreement.id,
    network: agreement.network,
    role,
    status: agreement.status,
    merchantName: agreement.merchant_name,
    title: agreement.title,
    asset: agreement.asset,
    principal: agreement.principal,
    feeBps: agreement.fee_bps,
    fundedAmount: agreement.funded_amount,
    heldAmount: agg.held.toString(),
    releasedAmount: agg.released.toString(),
    returnedAmount: agg.returned.toString(),
    escrowFeesAmount: agg.fees.toString(),
    shortfallAmount: agg.shortfall.toString(),
    excessAmount: agg.excess.toString(),
    termsHash: agreement.terms_hash,
    createdAt: toDate(agreement.created_at).toISOString(),
    milestones: visibleMilestones,
  };

  if (role !== "collaborator") {
    out.creatorAddress = agreement.creator_address;
    out.clientAddress = agreement.client_address;
    out.resolverAddress = agreement.resolver_address;
    if (agreement.admin_address !== null) {
      out.adminAddress = agreement.admin_address;
    }
    if (agreement.fee_address !== null) out.feeAddress = agreement.fee_address;
    if (agreement.escrow_contract_id !== null) {
      out.escrowContractId = agreement.escrow_contract_id;
    }
    if (agreement.release_route_id !== null) {
      out.releaseRouteId = agreement.release_route_id;
    }
    if (agreement.resolution_route_id !== null) {
      out.resolutionRouteId = agreement.resolution_route_id;
    }
  }
  // Private workspace team labels are strictly owner-only (ADR-0014 / ADR-0017).
  if (role === "creator") {
    out.recipientLabels = parseJson<Record<string, string>>(
      agreement.recipient_labels,
      {},
    );
  }
  return out;
}

export function localProtectedEscrowStore(
  password: string,
  schema = "public",
): ProtectedEscrowStore {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) {
    throw new Error("Invalid workspace schema");
  }
  return protectedEscrowStore(
    postgres({
      host: "127.0.0.1",
      port: 55432,
      database: "novo",
      username: "novo",
      password,
      connection: { options: "-c search_path=" + schema },
      max: 4,
      idle_timeout: 20,
      connect_timeout: 3,
    }),
  );
}

// A web request can commit confirmation and crash before projecting its effects.
// Include the full funding history while rebuilding a partial total.
export async function escrowRecoveryQueue(client: Sql, network: string) {
  const rows = await client<RawAttemptRow[]>`
    SELECT a.*
    FROM escrow_attempts a
    JOIN protected_agreements g ON g.id = a.agreement_id AND g.network = a.network
    LEFT JOIN protected_milestones m ON m.agreement_id = g.id
      AND m.milestone_index = a.milestone_index
    WHERE a.network = ${network} AND (
      a.status = 'pending' OR (a.status = 'confirmed' AND (
        (a.action = 'fund' AND (g.status = 'awaiting_funding' OR EXISTS (
          SELECT 1 FROM escrow_attempts p
          WHERE p.network = g.network AND p.agreement_id = g.id
            AND p.action = 'fund' AND p.status = 'pending'
        ))) OR
        (a.action = 'approve' AND m.status = 'review') OR
        (a.action = 'dispute' AND m.status NOT IN ('disputed','resolved')) OR
        (a.action IN ('release','resolve') AND m.settled_tx_hash IS DISTINCT FROM a.tx_hash)
      ))
    )
    ORDER BY a.agreement_id, a.created_at, a.tx_hash
  `;
  const attempts = new Map<string, EscrowAttemptRecord[]>();
  for (const row of rows) {
    const group = attempts.get(row.agreement_id) ?? [];
    group.push(mapAttempt(row));
    attempts.set(row.agreement_id, group);
  }
  const agreements = await client<
    {
      id: string;
      creator_owner_id: string;
      creator_address: string;
      status: AgreementStatus;
    }[]
  >`
    SELECT id, creator_owner_id, creator_address, status
    FROM protected_agreements
    WHERE network = ${network} AND escrow_contract_id IS NOT NULL
    ORDER BY id
  `;
  return agreements
    .filter((g) => g.status !== "closed" || attempts.has(g.id))
    .map((g) => ({
      agreementId: g.id,
      viewerOwnerId: g.creator_owner_id,
      viewerAddress: g.creator_address,
      attempts: attempts.get(g.id) ?? [],
    }));
}

export function protectedEscrowStore(client: Sql): ProtectedEscrowStore {
  return {
    async createDraft(input) {
      validateDraft(input);
      const termsHash = await computeTermsHash(input);
      const cleanedLabels: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.recipientLabels)) {
        const key = k.trim();
        const val = v.trim();
        if (key && val) cleanedLabels[key] = val;
      }

      return client.begin(async (sql) => {
        const [row] = await sql<{ id: string }[]>`
          INSERT INTO protected_agreements (
            network,
            creator_owner_id,
            creator_address,
            client_address,
            resolver_address,
            asset,
            merchant_name,
            title,
            principal,
            fee_bps,
            status,
            terms_hash,
            recipient_labels
          ) VALUES (
            ${input.network},
            ${input.creatorOwnerId}::uuid,
            ${input.creatorAddress.trim()},
            ${input.clientAddress.trim()},
            ${input.resolverAddress.trim()},
            ${input.asset.trim()},
            ${input.merchantName.trim()},
            ${input.title.trim()},
            ${input.principal},
            ${input.feeBps},
            'draft',
            ${termsHash},
            ${JSON.stringify(cleanedLabels)}::jsonb
          )
          RETURNING id
        `;
        if (!row) throw new Error("Failed to create protected agreement draft");

        for (let i = 0; i < input.milestones.length; i += 1) {
          const ms = input.milestones[i]!;
          await sql`
            INSERT INTO protected_milestones (
              agreement_id,
              milestone_index,
              title,
              amount,
              revision_allowance,
              criteria,
              recipients,
              status
            ) VALUES (
              ${row.id}::uuid,
              ${i},
              ${ms.title.trim()},
              ${ms.amount},
              ${ms.revisionAllowance},
              ${JSON.stringify(ms.criteria)}::jsonb,
              ${JSON.stringify(ms.recipients)}::jsonb,
              'pending'
            )
          `;
        }
        return { id: row.id, termsHash };
      });
    },

    async acceptTerms(input) {
      await client.begin(async (sql) => {
        const [ag] = await sql<RawAgreementRow[]>`
          SELECT * FROM protected_agreements
          WHERE id = ${input.agreementId}::uuid
          FOR UPDATE
        `;
        if (!ag) throw new Error("Agreement not found");
        if (ag.client_address !== input.clientAddress) {
          throw new Error("Only the designated client may accept terms");
        }
        if (ag.status !== "draft") {
          throw new Error("Agreement is no longer awaiting acceptance");
        }
        if (ag.terms_hash !== input.termsHash) {
          throw new Error("Agreement terms changed; review latest version");
        }
        await sql`
          UPDATE protected_agreements
          SET status = 'accepted',
              accepted_at = clock_timestamp(),
              updated_at = clock_timestamp()
          WHERE id = ${input.agreementId}::uuid
        `;
      });
    },

    async bindContracts(input) {
      await client.begin(async (sql) => {
        const [ag] = await sql<RawAgreementRow[]>`
          SELECT * FROM protected_agreements
          WHERE id = ${input.agreementId}::uuid
          FOR UPDATE
        `;
        if (!ag) throw new Error("Agreement not found");
        if (ag.creator_owner_id !== input.creatorOwnerId) {
          throw new Error("Only the agreement creator may bind contracts");
        }
        if (ag.status !== "accepted") {
          throw new Error("Agreement terms must be accepted before binding");
        }
        const distinct = [
          input.escrowContractId,
          input.releaseRouteId,
          input.resolutionRouteId,
          input.feeAddress,
          ag.client_address,
          ag.resolver_address,
        ];
        if (new Set(distinct).size !== distinct.length) {
          throw new Error("Contract routes and roles must be distinct");
        }
        await sql`
          UPDATE protected_agreements
          SET escrow_contract_id = ${input.escrowContractId},
              release_route_id = ${input.releaseRouteId},
              resolution_route_id = ${input.resolutionRouteId},
              admin_address = ${input.adminAddress},
              fee_address = ${input.feeAddress},
              status = 'awaiting_funding',
              updated_at = clock_timestamp()
          WHERE id = ${input.agreementId}::uuid
        `;
      });
    },

    async recordFunding(input) {
      if (!NONNEG_INT_RE.test(input.newFundedAmount)) {
        throw new Error("Invalid funded amount");
      }
      return client.begin(async (sql) => {
        const [ag] = await sql<RawAgreementRow[]>`
          SELECT * FROM protected_agreements
          WHERE id = ${input.agreementId}::uuid
          FOR UPDATE
        `;
        if (!ag) throw new Error("Agreement not found");
        if (
          ag.status !== "awaiting_funding" &&
          ag.status !== "active" &&
          ag.status !== "needs_reconciliation"
        ) {
          throw new Error("Agreement is not ready for funding");
        }
        const current = BigInt(ag.funded_amount);
        const incoming = BigInt(input.newFundedAmount);
        const funded = incoming > current ? incoming : current;
        const principal = BigInt(ag.principal);

        let nextStatus: AgreementStatus = ag.status;
        if (funded > principal) {
          nextStatus = "needs_reconciliation";
        } else if (funded === principal && ag.status === "awaiting_funding") {
          nextStatus = "active";
          await sql`
            UPDATE protected_milestones
            SET status = 'ready', updated_at = clock_timestamp()
            WHERE agreement_id = ${input.agreementId}::uuid
              AND status = 'pending'
          `;
        }
        await sql`
          UPDATE protected_agreements
          SET funded_amount = ${funded.toString()},
              status = ${nextStatus},
              updated_at = clock_timestamp()
          WHERE id = ${input.agreementId}::uuid
        `;
        return { status: nextStatus, fundedAmount: funded.toString() };
      });
    },

    async submitDelivery(input) {
      return client.begin(async (sql) => {
        const [ag] = await sql<RawAgreementRow[]>`
          SELECT * FROM protected_agreements
          WHERE id = ${input.agreementId}::uuid
          FOR UPDATE
        `;
        if (!ag) throw new Error("Agreement not found");
        if (ag.creator_address !== input.creatorAddress) {
          throw new Error("Only the creator may submit delivery evidence");
        }
        if (ag.status !== "active") {
          throw new Error("Agreement must be fully funded and active");
        }
        const [ms] = await sql<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
          FOR UPDATE
        `;
        if (!ms) throw new Error("Milestone not found");
        if (ms.status !== "ready" && ms.status !== "changes") {
          throw new Error("Milestone is not accepting submissions");
        }
        const criteria = parseJson<EscrowCriterion[]>(ms.criteria, []);
        const supplied = new Set(
          input.evidence
            .filter((e) => e.reference.trim().length > 0)
            .map((e) => e.criterionId.trim()),
        );
        const missing = criteria
          .map((c) => c.id.trim())
          .filter((id) => !supplied.has(id));
        if (missing.length > 0) {
          throw new Error(
            `Missing evidence for criteria: ${missing.join(", ")}`,
          );
        }

        const version = ms.current_version + 1;
        const deadline = input.submittedAtSec + REVIEW_WINDOW_SECONDS;
        await sql`
          INSERT INTO milestone_submissions (
            agreement_id,
            milestone_index,
            version,
            submitted_by,
            evidence,
            submitted_at
          ) VALUES (
            ${input.agreementId}::uuid,
            ${input.milestoneIndex},
            ${version},
            ${input.creatorAddress},
            ${JSON.stringify(
              input.evidence.map((e) => ({
                criterionId: e.criterionId.trim(),
                reference: e.reference.trim(),
              })),
            )}::jsonb,
            ${input.submittedAtSec.toString()}::bigint
          )
        `;
        let lockedUrl: string | null = null;
        let lockedPreview: string | null = null;
        let lockedNote: string | null = null;
        const rawLockedUrl = input.lockedDeliveryUrl?.trim();
        if (rawLockedUrl) {
          if (rawLockedUrl.length > 2048) {
            throw new Error("Deliverable URL exceeds 2048 characters");
          }
          let parsedUrl: URL;
          try {
            parsedUrl = new URL(rawLockedUrl);
          } catch {
            throw new Error("Deliverable URL must be a valid https:// URL");
          }
          if (parsedUrl.protocol !== "https:") {
            throw new Error("Deliverable URL must use https://");
          }
          lockedUrl = rawLockedUrl;
          const previewTrimmed = input.lockedDeliveryPreview?.trim();
          if (previewTrimmed) {
            if (previewTrimmed.length > 280) {
              throw new Error("Delivery preview exceeds 280 characters");
            }
            lockedPreview = previewTrimmed;
          }
          const noteTrimmed = input.lockedDeliveryNote?.trim();
          if (noteTrimmed) {
            if (noteTrimmed.length > 280) {
              throw new Error("Delivery note exceeds 280 characters");
            }
            lockedNote = noteTrimmed;
          }
        }
        await sql`
          UPDATE protected_milestones
          SET status = 'review',
              current_version = ${version},
              review_deadline = ${deadline.toString()}::bigint,
              delivery_url = COALESCE(${lockedUrl}, delivery_url),
              delivery_preview = COALESCE(${lockedPreview}, delivery_preview),
              delivery_note = COALESCE(${lockedNote}, delivery_note),
              updated_at = clock_timestamp()
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
        `;
        return { version, reviewDeadline: deadline };
      });
    },

    async requestRevision(input) {
      return client.begin(async (sql) => {
        const [ag] = await sql<RawAgreementRow[]>`
          SELECT * FROM protected_agreements
          WHERE id = ${input.agreementId}::uuid
          FOR UPDATE
        `;
        if (!ag) throw new Error("Agreement not found");
        if (ag.client_address !== input.clientAddress) {
          throw new Error("Only the designated client may request revisions");
        }
        const [ms] = await sql<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
          FOR UPDATE
        `;
        if (!ms) throw new Error("Milestone not found");
        const status = effectiveStatus(
          ms.status,
          ms.review_deadline,
          input.nowSec,
        );
        if (status === "overdue") {
          throw new Error("Review deadline elapsed; approve or escalate");
        }
        if (status !== "review") {
          throw new Error("Milestone is not awaiting review");
        }
        if (input.targetVersion !== ms.current_version) {
          throw new Error("Revision targets a stale or duplicate version");
        }
        if (ms.revisions_used >= ms.revision_allowance) {
          throw new Error("No included revision rounds remain");
        }
        if (!input.reason.trim()) {
          throw new Error("Revision reason is required");
        }
        const criteria = parseJson<EscrowCriterion[]>(ms.criteria, []);
        const allowed = new Set(criteria.map((c) => c.id.trim()));
        if (
          input.unmetCriteria.length === 0 ||
          input.unmetCriteria.some((id) => !allowed.has(id.trim()))
        ) {
          throw new Error("Invalid unmet criteria");
        }

        await sql`
          INSERT INTO milestone_feedback (
            agreement_id,
            milestone_index,
            target_version,
            requested_by,
            unmet_criteria,
            reason,
            requested_at
          ) VALUES (
            ${input.agreementId}::uuid,
            ${input.milestoneIndex},
            ${input.targetVersion},
            ${input.clientAddress},
            ${JSON.stringify(input.unmetCriteria.map((id) => id.trim()))}::jsonb,
            ${input.reason.trim()},
            ${input.nowSec.toString()}::bigint
          )
        `;
        const used = ms.revisions_used + 1;
        await sql`
          UPDATE protected_milestones
          SET status = 'changes',
              revisions_used = ${used},
              review_deadline = NULL,
              updated_at = clock_timestamp()
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
        `;
        return {
          revisionsUsed: used,
          remainingRounds: ms.revision_allowance - used,
        };
      });
    },

    async recordApproval(input) {
      await client.begin(async (sql) => {
        const [ag] = await sql<RawAgreementRow[]>`
          SELECT * FROM protected_agreements
          WHERE id = ${input.agreementId}::uuid
          FOR UPDATE
        `;
        if (!ag) throw new Error("Agreement not found");
        if (ag.client_address !== input.clientAddress) {
          throw new Error("Only the designated client may approve delivery");
        }
        const [ms] = await sql<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
          FOR UPDATE
        `;
        if (!ms) throw new Error("Milestone not found");
        if (ms.status !== "review") {
          throw new Error("Milestone is not awaiting approval");
        }
        await sql`
          UPDATE protected_milestones
          SET status = 'approved',
              approved_at = clock_timestamp(),
              updated_at = clock_timestamp()
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
        `;
      });
    },

    async recordRelease(input) {
      return client.begin(async (sql) => {
        const [ag] = await sql<RawAgreementRow[]>`
          SELECT * FROM protected_agreements
          WHERE id = ${input.agreementId}::uuid
          FOR UPDATE
        `;
        if (!ag) throw new Error("Agreement not found");
        const [ms] = await sql<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
          FOR UPDATE
        `;
        if (!ms) throw new Error("Milestone not found");
        if (ms.status !== "approved") {
          throw new Error("Milestone must be approved before release");
        }
        const released = BigInt(input.releasedAmount);
        const fee = BigInt(input.escrowFee);
        const creditSum = input.credits.reduce(
          (acc, c) => acc + BigInt(c.amount),
          0n,
        );
        if (
          released <= 0n ||
          fee < 0n ||
          creditSum !== released ||
          released + fee !== BigInt(ms.amount)
        ) {
          throw new Error("Release settlement amounts do not reconcile");
        }
        await sql`
          UPDATE protected_milestones
          SET status = 'released',
              settled_released = ${released.toString()},
              settled_returned = '0',
              settled_fee = ${fee.toString()},
              settled_credits = ${JSON.stringify(input.credits)}::jsonb,
              settled_tx_hash = ${input.txHash},
              settled_ledger = ${input.ledger.toString()}::bigint,
              updated_at = clock_timestamp()
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
        `;
        const all = await sql<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ${input.agreementId}::uuid
          ORDER BY milestone_index ASC
        `;
        const agg = computeAggregateAmounts(
          ag.principal,
          ag.funded_amount,
          all,
        );
        const agreementStatus: AgreementStatus = agg.canClose
          ? "closed"
          : agg.needsReconciliation
            ? "needs_reconciliation"
            : ag.status;
        await sql`
          UPDATE protected_agreements
          SET status = ${agreementStatus},
              updated_at = clock_timestamp()
          WHERE id = ${input.agreementId}::uuid
        `;
        return { agreementStatus };
      });
    },

    async recordDispute(input) {
      await client.begin(async (sql) => {
        const [ag] = await sql<RawAgreementRow[]>`
          SELECT * FROM protected_agreements
          WHERE id = ${input.agreementId}::uuid
          FOR UPDATE
        `;
        if (!ag) throw new Error("Agreement not found");
        if (
          input.actorAddress !== ag.creator_address &&
          input.actorAddress !== ag.client_address
        ) {
          throw new Error("Only creator or client may open a dispute");
        }
        if (!input.reason.trim()) {
          throw new Error("Dispute reason is required");
        }
        const [ms] = await sql<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
          FOR UPDATE
        `;
        if (!ms) throw new Error("Milestone not found");
        if (
          ms.status !== "ready" &&
          ms.status !== "review" &&
          ms.status !== "changes" &&
          ms.status !== "approved"
        ) {
          throw new Error(
            "Milestone cannot enter dispute in its current state",
          );
        }
        await sql`
          UPDATE protected_milestones
          SET status = 'disputed',
              disputed_by = ${input.actorAddress},
              dispute_reason = ${input.reason.trim()},
              disputed_at = clock_timestamp(),
              updated_at = clock_timestamp()
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
        `;
      });
    },

    async recordResolution(input) {
      return client.begin(async (sql) => {
        const [ag] = await sql<RawAgreementRow[]>`
          SELECT * FROM protected_agreements
          WHERE id = ${input.agreementId}::uuid
          FOR UPDATE
        `;
        if (!ag) throw new Error("Agreement not found");
        if (ag.resolver_address !== input.resolverAddress) {
          throw new Error("Only the designated resolver may settle disputes");
        }
        const [ms] = await sql<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
          FOR UPDATE
        `;
        if (!ms) throw new Error("Milestone not found");
        if (ms.status !== "disputed") {
          throw new Error("Milestone is not currently disputed");
        }
        const released = BigInt(input.teamReleasedAmount);
        const returned = BigInt(input.clientReturnedAmount);
        const fee = BigInt(input.escrowFee);
        const creditSum = input.credits.reduce(
          (acc, c) => acc + BigInt(c.amount),
          0n,
        );
        if (
          released < 0n ||
          returned < 0n ||
          fee < 0n ||
          creditSum !== released ||
          released + returned + fee !== BigInt(ms.amount)
        ) {
          throw new Error("Resolution settlement amounts do not reconcile");
        }
        await sql`
          UPDATE protected_milestones
          SET status = 'resolved',
              settled_released = ${released.toString()},
              settled_returned = ${returned.toString()},
              settled_fee = ${fee.toString()},
              settled_credits = ${JSON.stringify(input.credits)}::jsonb,
              settled_tx_hash = ${input.txHash},
              settled_ledger = ${input.ledger.toString()}::bigint,
              updated_at = clock_timestamp()
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
        `;
        const all = await sql<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ${input.agreementId}::uuid
          ORDER BY milestone_index ASC
        `;
        const agg = computeAggregateAmounts(
          ag.principal,
          ag.funded_amount,
          all,
        );
        const agreementStatus: AgreementStatus = agg.canClose
          ? "closed"
          : agg.needsReconciliation
            ? "needs_reconciliation"
            : ag.status;
        await sql`
          UPDATE protected_agreements
          SET status = ${agreementStatus},
              updated_at = clock_timestamp()
          WHERE id = ${input.agreementId}::uuid
        `;
        return { agreementStatus };
      });
    },

    async purgeResolvedEvidence(input) {
      return client.begin(async (sql) => {
        const [ag] = await sql<RawAgreementRow[]>`
          SELECT * FROM protected_agreements
          WHERE id = ${input.agreementId}::uuid
          FOR UPDATE
        `;
        if (!ag) throw new Error("Agreement not found");
        if (
          input.actorAddress !== ag.creator_address &&
          input.actorAddress !== ag.resolver_address
        ) {
          throw new Error("Not authorized to purge milestone evidence");
        }
        const [ms] = await sql<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
          FOR UPDATE
        `;
        if (!ms) throw new Error("Milestone not found");
        if (ms.status !== "resolved" && ms.status !== "released") {
          throw new Error(
            "Cannot purge evidence while milestone is active or disputed",
          );
        }
        const delSubs = await sql`
          DELETE FROM milestone_submissions
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
          RETURNING id
        `;
        const delFb = await sql`
          DELETE FROM milestone_feedback
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
          RETURNING id
        `;
        await sql`
          UPDATE protected_milestones
          SET evidence_purged_at = clock_timestamp(),
              updated_at = clock_timestamp()
          WHERE agreement_id = ${input.agreementId}::uuid
            AND milestone_index = ${input.milestoneIndex}
        `;
        return {
          deletedSubmissions: delSubs.length,
          deletedFeedback: delFb.length,
        };
      });
    },

    async recordAttempt(input) {
      const [row] = await client<RawAttemptRow[]>`
        INSERT INTO escrow_attempts (
          network,
          agreement_id,
          milestone_index,
          action,
          tx_hash,
          actor_address,
          status
        ) VALUES (
          ${input.network},
          ${input.agreementId}::uuid,
          ${input.milestoneIndex ?? null},
          ${input.action},
          ${input.txHash},
          ${input.actorAddress},
          'pending'
        )
        RETURNING *
      `;
      if (!row) throw new Error("Failed to record escrow attempt");
      return mapAttempt(row);
    },

    async resolveAttempt(input) {
      const [row] = await client<RawAttemptRow[]>`
        UPDATE escrow_attempts
        SET status = ${input.status},
            ledger = ${input.ledger !== undefined ? input.ledger.toString() : null}::bigint,
            updated_at = clock_timestamp()
        WHERE network = ${input.network}
          AND tx_hash = ${input.txHash}
          AND status = 'pending'
        RETURNING *
      `;
      return row ? mapAttempt(row) : undefined;
    },

    async listPendingAttempts(network, agreementId) {
      const rows = agreementId
        ? await client<RawAttemptRow[]>`
            SELECT * FROM escrow_attempts
            WHERE network = ${network}
              AND agreement_id = ${agreementId}::uuid
              AND status = 'pending'
            ORDER BY created_at ASC
          `
        : await client<RawAttemptRow[]>`
            SELECT * FROM escrow_attempts
            WHERE network = ${network}
              AND status = 'pending'
            ORDER BY created_at ASC
          `;
      return rows.map(mapAttempt);
    },

    async getAgreementForViewer(input) {
      const [ag] = await client<RawAgreementRow[]>`
        SELECT * FROM protected_agreements
        WHERE id = ${input.agreementId}::uuid
      `;
      if (!ag) return undefined;
      const [milestones, submissions, feedback] = await Promise.all([
        client<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ${ag.id}::uuid
          ORDER BY milestone_index ASC
        `,
        client<RawSubmissionRow[]>`
          SELECT * FROM milestone_submissions
          WHERE agreement_id = ${ag.id}::uuid
          ORDER BY milestone_index ASC, version ASC
        `,
        client<RawFeedbackRow[]>`
          SELECT * FROM milestone_feedback
          WHERE agreement_id = ${ag.id}::uuid
          ORDER BY milestone_index ASC, target_version ASC
        `,
      ]);
      return projectAgreement(
        ag,
        milestones,
        submissions,
        feedback,
        input.viewerAddress,
        input.viewerOwnerId,
        input.nowSec,
      );
    },

    async listAgreementsForViewer(input) {
      const agreements = await client<RawAgreementRow[]>`
        SELECT DISTINCT a.*
        FROM protected_agreements a
        LEFT JOIN protected_milestones m ON m.agreement_id = a.id
        WHERE a.network = ${input.network}
          AND (
            a.creator_owner_id = ${input.viewerOwnerId}::uuid
            OR a.client_address = ${input.viewerAddress}
            OR a.resolver_address = ${input.viewerAddress}
            OR EXISTS (
              SELECT 1
              FROM jsonb_array_elements(m.recipients) elem
              WHERE elem->>'address' = ${input.viewerAddress}
            )
          )
        ORDER BY a.created_at DESC
      `;
      if (agreements.length === 0) return [];

      const ids = agreements.map((a) => a.id);
      const [milestones, submissions, feedback] = await Promise.all([
        client<RawMilestoneRow[]>`
          SELECT * FROM protected_milestones
          WHERE agreement_id = ANY(${ids}::uuid[])
          ORDER BY milestone_index ASC
        `,
        client<RawSubmissionRow[]>`
          SELECT * FROM milestone_submissions
          WHERE agreement_id = ANY(${ids}::uuid[])
          ORDER BY milestone_index ASC, version ASC
        `,
        client<RawFeedbackRow[]>`
          SELECT * FROM milestone_feedback
          WHERE agreement_id = ANY(${ids}::uuid[])
          ORDER BY milestone_index ASC, target_version ASC
        `,
      ]);

      const msByAg = new Map<string, RawMilestoneRow[]>();
      for (const m of milestones) {
        const list = msByAg.get(m.agreement_id) ?? [];
        list.push(m);
        msByAg.set(m.agreement_id, list);
      }
      const subByAg = new Map<string, RawSubmissionRow[]>();
      for (const s of submissions) {
        const list = subByAg.get(s.agreement_id) ?? [];
        list.push(s);
        subByAg.set(s.agreement_id, list);
      }
      const fbByAg = new Map<string, RawFeedbackRow[]>();
      for (const f of feedback) {
        const list = fbByAg.get(f.agreement_id) ?? [];
        list.push(f);
        fbByAg.set(f.agreement_id, list);
      }

      const views: EscrowAgreementView[] = [];
      for (const ag of agreements) {
        const view = projectAgreement(
          ag,
          msByAg.get(ag.id) ?? [],
          subByAg.get(ag.id) ?? [],
          fbByAg.get(ag.id) ?? [],
          input.viewerAddress,
          input.viewerOwnerId,
          input.nowSec,
        );
        if (view) views.push(view);
      }
      return views;
    },

    async getHeldInEscrowTotal(network, viewerAddress) {
      const agreements = await client<RawAgreementRow[]>`
        SELECT DISTINCT a.*
        FROM protected_agreements a
        LEFT JOIN protected_milestones m ON m.agreement_id = a.id
        WHERE a.network = ${network}
          AND a.status IN ('awaiting_funding', 'active', 'needs_reconciliation')
          AND (
            a.creator_address = ${viewerAddress}
            OR EXISTS (
              SELECT 1
              FROM jsonb_array_elements(m.recipients) elem
              WHERE elem->>'address' = ${viewerAddress}
            )
          )
      `;
      if (agreements.length === 0) return "0";
      const ids = agreements.map((a) => a.id);
      const milestones = await client<RawMilestoneRow[]>`
        SELECT * FROM protected_milestones
        WHERE agreement_id = ANY(${ids}::uuid[])
      `;
      const msByAg = new Map<string, RawMilestoneRow[]>();
      for (const m of milestones) {
        const list = msByAg.get(m.agreement_id) ?? [];
        list.push(m);
        msByAg.set(m.agreement_id, list);
      }
      let heldTotal = 0n;
      for (const ag of agreements) {
        heldTotal += computeAggregateAmounts(
          ag.principal,
          ag.funded_amount,
          msByAg.get(ag.id) ?? [],
        ).held;
      }
      return heldTotal.toString();
    },
  };
}
