export const STROOPS = 10_000_000n;
export const TOTAL_BPS = 10_000n;
export const STELLAR_ACCOUNT_RE = /^G[A-Z2-7]{55}$/;
export const STELLAR_ADDR_RE = /^[GC][A-Z2-7]{55}$/;
export const CONTRACT_ID_RE = /^C[A-Z2-7]{55}$/;

const USDC_RE = /^\d+(?:\.\d{1,7})?$/;
const PCT_RE = /^\d+(?:\.\d{1,2})?$/;

export type SplitRecipient = {
  address: string;
  bps: number;
};

export type ReleasePreview = {
  gross: bigint;
  escrowFee: bigint;
  teamNet: bigint;
  credits: { address: string; amount: bigint }[];
};

export type ResolutionPreview = {
  milestoneGross: bigint;
  clientGross: bigint;
  clientFee: bigint;
  clientNet: bigint;
  teamGross: bigint;
  teamFee: bigint;
  teamNet: bigint;
  totalFee: bigint;
  teamCredits: { address: string; amount: bigint }[];
};

export function parseUsdcSafe(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!USDC_RE.test(trimmed)) return null;
  const [whole = "0", frac = ""] = trimmed.split(".");
  const stroops = BigInt(whole) * STROOPS + BigInt(frac.padEnd(7, "0"));
  return stroops > 0n ? stroops : null;
}

export function parseNonNegUsdcSafe(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!USDC_RE.test(trimmed)) return null;
  const [whole = "0", frac = ""] = trimmed.split(".");
  return BigInt(whole) * STROOPS + BigInt(frac.padEnd(7, "0"));
}

export function parsePercentBps(raw: string): number | null {
  const trimmed = raw.trim();
  if (!PCT_RE.test(trimmed)) return null;
  const [whole = "0", frac = ""] = trimmed.split(".");
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(bps) && bps > 0 && bps <= 10_000 ? bps : null;
}

export function formatStroops(raw: bigint | string): string {
  const value = typeof raw === "bigint" ? raw : BigInt(raw);
  const sign = value < 0n ? "-" : "";
  const abs = value < 0n ? -value : value;
  const whole = abs / STROOPS;
  const frac = (abs % STROOPS)
    .toString()
    .padStart(7, "0")
    .replace(/0+$/, "")
    .padEnd(2, "0");
  return `${sign}${whole.toString()}.${frac}`;
}

export function formatXlm(raw: string): string {
  const value = BigInt(raw);
  const whole = value / STROOPS;
  const frac = (value % STROOPS).toString().padStart(7, "0").replace(/0+$/, "");
  return `${whole.toString()}.${frac || "0"}`;
}

export function formatBps(bps: number): string {
  return `${(bps / 100)
    .toFixed(2)
    .replace(/\.00$/, "")
    .replace(/(\.\d)0$/, "$1")}%`;
}

export function formatUnix(unixSeconds: string | number): string {
  const date = new Date(Number(unixSeconds) * 1000);
  if (!Number.isFinite(date.getTime())) return "Invalid date";
  const utc = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  const local = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).format(date);
  return `${utc} UTC (${local})`;
}

export function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function allocateSplit(
  amount: bigint,
  recipients: readonly SplitRecipient[],
): { address: string; amount: bigint }[] | null {
  if (recipients.length === 0) return null;
  const seen = new Set<string>();
  let total = 0n;
  for (const r of recipients) {
    if (!r.address.trim() || seen.has(r.address) || r.bps <= 0) return null;
    seen.add(r.address);
    total += BigInt(r.bps);
  }
  if (total !== TOTAL_BPS) return null;
  const credits = recipients.map((r) => ({
    address: r.address,
    amount: (amount * BigInt(r.bps)) / TOTAL_BPS,
  }));
  const remainder = credits.reduce(
    (left, credit) => left - credit.amount,
    amount,
  );
  const first = credits[0];
  if (first) first.amount += remainder;
  if (credits.some((c) => c.amount <= 0n)) return null;
  return credits;
}

export function previewReleaseBreakdown(
  gross: bigint,
  feeBps: bigint,
  recipients: readonly SplitRecipient[],
): ReleasePreview | null {
  if (gross <= 0n || feeBps < 0n || feeBps >= TOTAL_BPS) return null;
  const escrowFee = (gross * feeBps) / TOTAL_BPS;
  const teamNet = gross - escrowFee;
  if (teamNet <= 0n) return null;
  const credits = allocateSplit(teamNet, recipients);
  if (!credits) return null;
  return { gross, escrowFee, teamNet, credits };
}

export function previewResolutionBreakdown(
  milestoneGross: bigint,
  clientGross: bigint,
  teamGross: bigint,
  feeBps: bigint,
  recipients: readonly SplitRecipient[],
): ResolutionPreview | null {
  if (
    milestoneGross <= 0n ||
    clientGross < 0n ||
    teamGross < 0n ||
    clientGross + teamGross !== milestoneGross ||
    feeBps < 0n ||
    feeBps >= TOTAL_BPS
  ) {
    return null;
  }
  const clientFee = (clientGross * feeBps) / TOTAL_BPS;
  const clientNet = clientGross - clientFee;
  const teamFee = (teamGross * feeBps) / TOTAL_BPS;
  const teamNet = teamGross - teamFee;
  const totalFee = clientFee + teamFee;

  let teamCredits: { address: string; amount: bigint }[] = [];
  if (teamGross > 0n) {
    if (teamNet <= 0n) return null;
    const allocated = allocateSplit(teamNet, recipients);
    if (!allocated) return null;
    teamCredits = allocated;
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

export function describeAgreementNextActor(
  status: string,
  hasShortfall: boolean,
  hasExcess: boolean,
): string {
  if (hasExcess || status === "needs_reconciliation") {
    return "Next: 2-of-3 multisig resolver reconciles excess balance once all milestones are terminal.";
  }
  switch (status) {
    case "draft":
      return "Next: Client reviews terms and accepts the agreement.";
    case "accepted":
      return "Next: Creator deploys and binds the verified Testnet escrow contracts.";
    case "awaiting_funding":
      return hasShortfall
        ? "Next: Client funds the remaining escrow shortfall on Testnet."
        : "Next: Client funds the escrow contract on Testnet.";
    case "active":
      return "Next: Follow each milestone status below to deliver, review, approve, or release.";
    case "closed":
      return "Settled: All milestones are closed and held balance is 0.00 USDC.";
    default:
      return "Next: Refresh to inspect the latest agreement status.";
  }
}

export function describeMilestoneNextActor(
  status: string,
  agreementStatus: string,
): string {
  if (
    agreementStatus !== "active" &&
    agreementStatus !== "needs_reconciliation" &&
    agreementStatus !== "closed"
  ) {
    return "Waiting for agreement funding before milestone work begins.";
  }
  switch (status) {
    case "pending":
      return "Waiting for earlier milestones to settle.";
    case "ready":
      return "Next: Creator submits delivery evidence for all criteria.";
    case "review":
      return "Next: Client approves delivery or requests a bounded revision.";
    case "changes":
      return "Next: Creator addresses requested criteria and submits a new version.";
    case "overdue":
      return "Overdue: Review window elapsed. No automatic payout occurs; client or creator may escalate, or client may approve.";
    case "approved":
      return "Next: Client triggers Release funds (separate action from approval).";
    case "released":
      return "Settled: Funds released to payout destinations.";
    case "disputed":
      return "Next: 2-of-3 multisig resolver reviews scoped evidence and settles the split.";
    case "resolved":
      return "Settled: Dispute resolved on-chain.";
    default:
      return "Next: Refresh to inspect milestone status.";
  }
}
