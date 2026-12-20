import { calculateSplit, type Recipient } from "./index";

export const REVIEW_WINDOW_SECONDS = 604_800n;
export const MIN_PROTECTED_MILESTONES = 2;
export const MAX_PROTECTED_MILESTONES = 16;
export const MAX_PROTECTED_RECIPIENTS = 16;
export const TRUSTLESS_WORK_FEE_BPS = 30n;
const TOTAL_BPS = 10_000n;

export type MilestoneCriterion = {
  readonly id: string;
  readonly label: string;
  readonly requiredEvidence: string;
};

export type ProtectedMilestoneSpec = {
  readonly title: string;
  readonly amount: bigint;
  readonly revisionAllowance: number;
  readonly criteria: readonly MilestoneCriterion[];
  readonly recipients: readonly Recipient[];
};

export type ProtectedAgreementSpec = {
  readonly merchantName: string;
  readonly title: string;
  readonly asset: string;
  readonly creator: string;
  readonly client: string;
  readonly resolver: string;
  readonly principal: bigint;
  readonly feeBps: bigint;
  readonly milestones: readonly ProtectedMilestoneSpec[];
};

export type ProtectedCredit = {
  readonly address: string;
  readonly amount: bigint;
};

export type ProtectedReleaseBreakdown = {
  readonly gross: bigint;
  readonly escrowFee: bigint;
  readonly teamNet: bigint;
  readonly credits: readonly ProtectedCredit[];
};

export type ProtectedResolutionBreakdown = {
  readonly milestoneGross: bigint;
  readonly clientGross: bigint;
  readonly clientFee: bigint;
  readonly clientNet: bigint;
  readonly teamGross: bigint;
  readonly teamFee: bigint;
  readonly teamNet: bigint;
  readonly totalFee: bigint;
  readonly teamCredits: readonly ProtectedCredit[];
};

export type MilestoneLifecycleStatus =
  | "pending"
  | "ready"
  | "review"
  | "changes"
  | "overdue"
  | "approved"
  | "released"
  | "disputed"
  | "resolved";

export type SubmissionEvidenceItem = {
  readonly criterionId: string;
  readonly reference: string;
};

export type MilestoneSnapshot = {
  readonly status: MilestoneLifecycleStatus;
  readonly amount: bigint;
  readonly settledReleased: bigint;
  readonly settledReturned: bigint;
  readonly settledFee: bigint;
};

export type AgreementTotals = {
  readonly expectedPrincipal: bigint;
  readonly fundedAmount: bigint;
  readonly held: bigint;
  readonly released: bigint;
  readonly returned: bigint;
  readonly escrowFees: bigint;
  readonly shortfall: bigint;
  readonly excess: bigint;
  readonly allTerminal: boolean;
  readonly needsReconciliation: boolean;
  readonly canClose: boolean;
};

export function validateProtectedAgreement(spec: ProtectedAgreementSpec): void {
  if (!spec.merchantName.trim() || !spec.title.trim() || !spec.asset.trim()) {
    throw new Error("Missing agreement identity fields");
  }
  if (spec.principal <= 0n) {
    throw new Error("Principal must be positive");
  }
  if (spec.feeBps < 0n || spec.feeBps >= TOTAL_BPS) {
    throw new Error("Invalid escrow fee basis points");
  }
  const core = [
    spec.creator.trim(),
    spec.client.trim(),
    spec.resolver.trim(),
    spec.asset.trim(),
  ];
  if (core.some((v) => !v) || new Set(core).size !== core.length) {
    throw new Error("Agreement roles and asset must be distinct");
  }
  if (
    spec.milestones.length < MIN_PROTECTED_MILESTONES ||
    spec.milestones.length > MAX_PROTECTED_MILESTONES
  ) {
    throw new Error("Protected agreements require 2 to 16 milestones");
  }

  let totalAmount = 0n;
  for (const ms of spec.milestones) {
    if (!ms.title.trim() || ms.amount <= 0n) {
      throw new Error("Milestone title and positive amount required");
    }
    if (!Number.isInteger(ms.revisionAllowance) || ms.revisionAllowance < 0) {
      throw new Error("Revision allowance must be a nonnegative integer");
    }
    if (ms.criteria.length === 0 || ms.criteria.length > 16) {
      throw new Error("Each milestone requires 1 to 16 acceptance criteria");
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
    if (
      ms.recipients.length === 0 ||
      ms.recipients.length > MAX_PROTECTED_RECIPIENTS
    ) {
      throw new Error("Each milestone requires 1 to 16 payout recipients");
    }
    for (const r of ms.recipients) {
      const addr = r.address.trim();
      if (
        addr === spec.client.trim() ||
        addr === spec.resolver.trim() ||
        addr === spec.asset.trim()
      ) {
        throw new Error("Recipient cannot overlap client, resolver, or asset");
      }
    }
    // Verify each milestone yields strictly positive net credits after fee deduction.
    calculateProtectedRelease(ms.amount, spec.feeBps, ms.recipients);
    totalAmount += ms.amount;
  }

  if (totalAmount !== spec.principal) {
    throw new Error("Milestone amounts must equal agreement principal");
  }
}

export function calculateProtectedRelease(
  gross: bigint,
  feeBps: bigint,
  recipients: readonly Recipient[],
): ProtectedReleaseBreakdown {
  if (gross <= 0n) {
    throw new Error("Release gross must be positive");
  }
  if (feeBps < 0n || feeBps >= TOTAL_BPS) {
    throw new Error("Invalid escrow fee basis points");
  }
  const escrowFee = (gross * feeBps) / TOTAL_BPS;
  const teamNet = gross - escrowFee;
  if (teamNet <= 0n) {
    throw new Error("Net team payout must be positive");
  }
  const credits = calculateSplit(teamNet, recipients);
  const creditSum = credits.reduce((acc, c) => acc + c.amount, 0n);
  if (creditSum + escrowFee !== gross) {
    throw new Error("Release accounting mismatch");
  }
  return { gross, escrowFee, teamNet, credits };
}

export function calculateProtectedResolution(
  milestoneGross: bigint,
  clientGross: bigint,
  teamGross: bigint,
  feeBps: bigint,
  recipients: readonly Recipient[],
): ProtectedResolutionBreakdown {
  if (milestoneGross <= 0n || clientGross < 0n || teamGross < 0n) {
    throw new Error("Resolution amounts must be valid");
  }
  if (clientGross + teamGross !== milestoneGross) {
    throw new Error(
      "Resolution gross amounts must exhaust milestone principal",
    );
  }
  if (feeBps < 0n || feeBps >= TOTAL_BPS) {
    throw new Error("Invalid escrow fee basis points");
  }
  const clientFee = (clientGross * feeBps) / TOTAL_BPS;
  const clientNet = clientGross - clientFee;
  const teamFee = (teamGross * feeBps) / TOTAL_BPS;
  const teamNet = teamGross - teamFee;
  const totalFee = clientFee + teamFee;

  let teamCredits: readonly ProtectedCredit[] = [];
  if (teamGross > 0n) {
    if (teamNet <= 0n) {
      throw new Error("Net team award must be positive");
    }
    teamCredits = calculateSplit(teamNet, recipients);
  }
  const creditSum = teamCredits.reduce((acc, c) => acc + c.amount, 0n);
  if (clientNet + creditSum + totalFee !== milestoneGross) {
    throw new Error("Resolution accounting mismatch");
  }
  return {
    milestoneGross,
    clientGross,
    clientFee,
    clientNet,
    teamGross,
    teamFee,
    teamNet,
    totalFee,
    teamCredits,
  };
}

export function computeReviewDeadline(submittedAtSec: bigint): bigint {
  if (submittedAtSec < 0n) {
    throw new Error("Submission timestamp must be nonnegative");
  }
  return submittedAtSec + REVIEW_WINDOW_SECONDS;
}

export function evaluateMilestoneStatus(
  status: MilestoneLifecycleStatus,
  reviewDeadlineSec: bigint | undefined,
  nowSec: bigint,
): MilestoneLifecycleStatus {
  if (
    status === "review" &&
    reviewDeadlineSec !== undefined &&
    nowSec >= reviewDeadlineSec
  ) {
    return "overdue";
  }
  return status;
}

export function validateSubmissionEvidence(
  criteria: readonly MilestoneCriterion[],
  items: readonly SubmissionEvidenceItem[],
): { ok: true } | { ok: false; missingCriterionIds: string[] } {
  const supplied = new Set<string>();
  for (const item of items) {
    if (item.reference.trim()) {
      supplied.add(item.criterionId.trim());
    }
  }
  const missingCriterionIds = criteria
    .map((c) => c.id.trim())
    .filter((id) => !supplied.has(id));
  if (missingCriterionIds.length > 0) {
    return { ok: false, missingCriterionIds };
  }
  return { ok: true };
}

export function validateRevisionRequest(input: {
  actorRole: "creator" | "client" | "resolver" | "collaborator" | "stranger";
  status: MilestoneLifecycleStatus;
  reviewDeadlineSec: bigint | undefined;
  nowSec: bigint;
  currentVersion: number;
  targetVersion: number;
  revisionsUsed: number;
  revisionAllowance: number;
  criteria: readonly MilestoneCriterion[];
  unmetCriteria: readonly string[];
  reason: string;
}): { ok: true } | { ok: false; reason: string } {
  if (input.actorRole !== "client") {
    return {
      ok: false,
      reason: "Only the designated client may request revisions",
    };
  }
  const effectiveStatus = evaluateMilestoneStatus(
    input.status,
    input.reviewDeadlineSec,
    input.nowSec,
  );
  if (effectiveStatus === "overdue") {
    return {
      ok: false,
      reason: "Review window expired; approve or escalate instead",
    };
  }
  if (effectiveStatus !== "review") {
    return { ok: false, reason: "Milestone is not awaiting review" };
  }
  if (input.targetVersion !== input.currentVersion) {
    return {
      ok: false,
      reason: "Revision request targets a stale submission version",
    };
  }
  if (input.revisionsUsed >= input.revisionAllowance) {
    return { ok: false, reason: "No included revision rounds remain" };
  }
  if (!input.reason.trim()) {
    return { ok: false, reason: "Revision reason is required" };
  }
  const allowedIds = new Set(input.criteria.map((c) => c.id.trim()));
  if (
    input.unmetCriteria.length === 0 ||
    input.unmetCriteria.some((id) => !allowedIds.has(id.trim()))
  ) {
    return { ok: false, reason: "Select at least one valid unmet criterion" };
  }
  return { ok: true };
}

export function canEscalateDispute(
  status: MilestoneLifecycleStatus,
  actorRole: "creator" | "client" | "resolver" | "collaborator" | "stranger",
): boolean {
  if (actorRole !== "creator" && actorRole !== "client") {
    return false;
  }
  return (
    status === "ready" ||
    status === "review" ||
    status === "changes" ||
    status === "overdue" ||
    status === "approved"
  );
}

export function reconcileAgreementTotals(input: {
  expectedPrincipal: bigint;
  fundedAmount: bigint;
  milestones: readonly MilestoneSnapshot[];
}): AgreementTotals {
  let released = 0n;
  let returned = 0n;
  let escrowFees = 0n;
  let allTerminal = input.milestones.length > 0;

  for (const ms of input.milestones) {
    released += ms.settledReleased;
    returned += ms.settledReturned;
    escrowFees += ms.settledFee;
    if (ms.status !== "released" && ms.status !== "resolved") {
      allTerminal = false;
    }
  }

  const distributed = released + returned + escrowFees;
  const held =
    input.fundedAmount > distributed ? input.fundedAmount - distributed : 0n;
  const shortfall =
    input.expectedPrincipal > input.fundedAmount
      ? input.expectedPrincipal - input.fundedAmount
      : 0n;
  const excess =
    input.fundedAmount > input.expectedPrincipal
      ? input.fundedAmount - input.expectedPrincipal
      : 0n;
  const needsReconciliation =
    excess > 0n ||
    distributed > input.fundedAmount ||
    (allTerminal && held > 0n);
  const canClose =
    allTerminal &&
    !needsReconciliation &&
    input.fundedAmount === input.expectedPrincipal &&
    distributed === input.fundedAmount;

  return {
    expectedPrincipal: input.expectedPrincipal,
    fundedAmount: input.fundedAmount,
    held,
    released,
    returned,
    escrowFees,
    shortfall,
    excess,
    allTerminal,
    needsReconciliation,
    canClose,
  };
}
