export type PriceSchedule = {
  readonly base: bigint;
  readonly early?: { readonly amount: bigint; readonly cutoff: bigint };
  readonly expiresAt: bigint;
};

function validateSchedule(schedule: PriceSchedule) {
  const { early, base } = schedule;
  if (
    base <= 0n ||
    schedule.expiresAt <= 0n ||
    (early &&
      (early.cutoff <= 0n ||
        early.amount <= 0n ||
        early.amount >= base ||
        early.cutoff >= schedule.expiresAt))
  ) {
    throw new Error("Invalid schedule");
  }
}

export function calculatePrice(
  schedule: PriceSchedule,
  ledgerTime: bigint,
): bigint {
  validateSchedule(schedule);
  if (ledgerTime >= schedule.expiresAt) throw new Error("Expired");
  const { early, base } = schedule;
  return early && ledgerTime < early.cutoff ? early.amount : base;
}

export type Recipient = { readonly address: string; readonly bps: bigint };
const totalBps = 10_000n;

export function calculateSplit(
  price: bigint,
  recipients: readonly Recipient[],
) {
  const seen = new Set<string>();
  let total = 0n;
  for (const { address, bps } of recipients) {
    if (!address.trim() || seen.has(address) || bps <= 0n)
      throw new Error("Invalid split");
    seen.add(address);
    total += bps;
  }
  if (total !== totalBps) throw new Error("Invalid split");
  const credits = recipients.map(({ address, bps }) => ({
    address,
    amount: (price * bps) / totalBps,
  }));
  const remainder = credits.reduce(
    (left, credit) => left - credit.amount,
    price,
  );
  const first = credits[0];
  if (first) first.amount += remainder;
  if (credits.some(({ amount }) => amount <= 0n))
    throw new Error("Nonpositive credit");
  return credits;
}

const maxDirectRecipients = 16;

type Credit = Readonly<{ address: string; amount: bigint }>;
type LinkState =
  | { readonly status: "open" | "cancelled" }
  | { readonly status: "paid"; readonly credits: readonly Credit[] };

/** One in-memory link. The paid state is the complete simulated distribution. */
export class LocalPaymentLink {
  #state: LinkState = Object.freeze({ status: "open" });

  readonly #schedule: PriceSchedule;
  readonly #recipients: readonly Recipient[];

  constructor(schedule: PriceSchedule, recipients: readonly Recipient[]) {
    if (recipients.length > maxDirectRecipients)
      throw new Error("Invalid split");
    this.#schedule = structuredClone(schedule);
    this.#recipients = structuredClone(recipients);
    validateSchedule(this.#schedule);
    calculateSplit(this.#schedule.base, this.#recipients);
    if (this.#schedule.early)
      calculateSplit(this.#schedule.early.amount, this.#recipients);
  }

  get state() {
    return this.#state;
  }

  cancel() {
    if (this.#state.status !== "open") throw new Error("Link closed");
    this.#state = Object.freeze({ status: "cancelled" });
  }

  settlePayment(
    ledgerTime: bigint,
    authorizedPrice: bigint,
    eligible: ReadonlySet<string>,
  ) {
    const price = calculatePrice(this.#schedule, ledgerTime);
    if (price !== authorizedPrice) throw new Error("Price changed");
    const credits = Object.freeze(
      calculateSplit(price, this.#recipients).map((credit) =>
        Object.freeze(credit),
      ),
    );
    if (credits.some(({ address }) => !eligible.has(address)))
      throw new Error("Ineligible recipient");
    if (this.#state.status !== "open") throw new Error("Link closed");
    this.#state = Object.freeze({ status: "paid", credits });
    return credits;
  }
}

export {
  MAX_PROTECTED_MILESTONES,
  MAX_PROTECTED_RECIPIENTS,
  MIN_PROTECTED_MILESTONES,
  REVIEW_WINDOW_SECONDS,
  TRUSTLESS_WORK_FEE_BPS,
  calculateProtectedRelease,
  calculateProtectedResolution,
  canEscalateDispute,
  computeReviewDeadline,
  evaluateMilestoneStatus,
  reconcileAgreementTotals,
  validateProtectedAgreement,
  validateRevisionRequest,
  validateSubmissionEvidence,
  type AgreementTotals,
  type MilestoneCriterion,
  type MilestoneLifecycleStatus,
  type MilestoneSnapshot,
  type ProtectedAgreementSpec,
  type ProtectedCredit,
  type ProtectedMilestoneSpec,
  type ProtectedReleaseBreakdown,
  type ProtectedResolutionBreakdown,
  type SubmissionEvidenceItem,
} from "./escrow";
