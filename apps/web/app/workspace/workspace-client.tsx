"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import logo from "../../design/novo.svg";
import type {
  connect as connectWallet,
  login as loginWallet,
} from "../../lib/wallet-login";
import "./workspace.css";

type WalletHandle = Awaited<ReturnType<typeof connectWallet>>;
type SessionHandle = Awaited<ReturnType<typeof loginWallet>>;

type AuthState =
  | { step: "connect"; message?: string }
  | { step: "busy"; message: string }
  | { step: "sign"; wallet: WalletHandle }
  | { step: "ready"; wallet: WalletHandle; session: SessionHandle };

type RecipientDraft = {
  id: string;
  address: string;
  label: string;
  percent: string;
};

type OwnerLink = {
  linkId: string;
  merchantName: string;
  title: string;
  recipientLabels: Record<string, string>;
  sharePath: string;
  createdAt: string;
  onChainError: boolean;
  state?: string;
  window?: string;
  base?: string;
  early?: { amount: string; cutoff: string };
  expiresAt?: string;
  currentPrice?: string;
  paidPrice?: string;
  recipients?: { address: string; bps: number }[];
};

type PreparedPublish = {
  xdr: string;
  txHash: string;
  predictedLinkId: string;
  networkFeeStroops: string;
  novoFeeStroops: "0";
};

type PreparedCancel = {
  linkId: string;
  xdr: string;
  txHash: string;
  networkFeeStroops: string;
  novoFeeStroops: "0";
};

type ActivityFilter = "all" | "open" | "paid" | "cancelled" | "expired";

type ActivityCredit = {
  position: number;
  recipient: string;
  bps: number;
  amount: string;
  label?: string;
};

type ActivityItem = {
  onChainId: string;
  status: "open" | "paid" | "cancelled" | "expired";
  role: "owner" | "collaborator";
  asset: string;
  merchantName: string | null;
  title: string | null;
  grossPrice: string;
  ownCredit: string;
  ownBps?: number;
  expiresAt: string;
  verifiedLedger: string;
  paidAt?: string;
  txHash?: string;
  allCredits?: ActivityCredit[];
};

type ActivityPayload = {
  cursor: {
    lastVerifiedLedger: string;
    lastScannedId: string;
    retentionGap: boolean;
    gapReason?: string;
    updatedAt: string;
  } | null;
  totals: {
    personalReceived: string;
    teamGrossManaged: string;
    escrowHeld: "0";
    novoFees: "0";
  };
  items: ActivityItem[];
};

type WorkspaceNoticeItem = {
  id: string;
  onChainId: string;
  kind: "direct_paid" | "direct_cancelled" | "direct_expired" | "retention_gap";
  payload: Record<string, unknown>;
  read: boolean;
  readAt?: string;
  createdAt: string;
};

type NotificationsPayload = {
  unreadCount: number;
  notifications: WorkspaceNoticeItem[];
};

const ACTIVITY_FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "paid", label: "Paid" },
  { id: "cancelled", label: "Cancelled" },
  { id: "expired", label: "Expired" },
];

function describeNotice(item: WorkspaceNoticeItem): string {
  const linkId = String(item.payload.linkId ?? item.onChainId);
  if (item.kind === "direct_paid") {
    const credit =
      typeof item.payload.ownCredit === "string"
        ? formatStroops(item.payload.ownCredit)
        : "0.00";
    const gross =
      typeof item.payload.grossPrice === "string"
        ? formatStroops(item.payload.grossPrice)
        : null;
    return gross
      ? `Link #${linkId} settled · ${credit} USDC credited to you (${gross} USDC total).`
      : `Link #${linkId} settled · ${credit} USDC credited to you.`;
  }
  if (item.kind === "direct_cancelled") {
    return `Link #${linkId} was cancelled on Stellar Testnet.`;
  }
  if (item.kind === "direct_expired") {
    return `Link #${linkId} expired without payment.`;
  }
  const reason =
    typeof item.payload.reason === "string"
      ? item.payload.reason
      : "Reconciliation gap detected.";
  return `Retention gap: ${reason}`;
}

const STROOPS = 10_000_000n;
const USDC_RE = /^\d+(?:\.\d{1,7})?$/;
const PCT_RE = /^\d+(?:\.\d{1,2})?$/;
const STELLAR_PUB_RE = /^G[A-Z2-7]{55}$/;

function parseUsdcSafe(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!USDC_RE.test(trimmed)) return null;
  const [whole = "0", frac = ""] = trimmed.split(".");
  const stroops = BigInt(whole) * STROOPS + BigInt(frac.padEnd(7, "0"));
  return stroops > 0n ? stroops : null;
}

function parsePercentBps(raw: string): number | null {
  const trimmed = raw.trim();
  if (!PCT_RE.test(trimmed)) return null;
  const [whole = "0", frac = ""] = trimmed.split(".");
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(bps) && bps > 0 && bps <= 10_000 ? bps : null;
}

function formatStroops(raw: bigint | string): string {
  const value = typeof raw === "bigint" ? raw : BigInt(raw);
  const whole = value / STROOPS;
  const frac = (value % STROOPS)
    .toString()
    .padStart(7, "0")
    .replace(/0+$/, "")
    .padEnd(2, "0");
  return `${whole.toString()}.${frac}`;
}

function formatXlm(raw: string): string {
  const value = BigInt(raw);
  const whole = value / STROOPS;
  const frac = (value % STROOPS).toString().padStart(7, "0").replace(/0+$/, "");
  return `${whole.toString()}.${frac || "0"}`;
}

function allocate(price: bigint, bpsList: number[]): bigint[] {
  let remainder = price;
  const out = bpsList.map((bps) => {
    const share = BigInt(bps);
    const amount =
      (price / 10_000n) * share + ((price % 10_000n) * share) / 10_000n;
    remainder -= amount;
    return amount;
  });
  if (out[0] !== undefined) out[0] += remainder;
  return out;
}

function toDatetimeLocal(offsetHours: number): string {
  const date = new Date(Date.now() + offsetHours * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatUnix(unixSeconds: string | number): string {
  const date = new Date(Number(unixSeconds) * 1000);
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

async function logoutServer() {
  await fetch("/api/auth/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    keepalive: true,
    redirect: "error",
  }).catch(() => {});
}

export function WorkspaceClient() {
  const signer = process.env.NEXT_PUBLIC_NOVO_AUTH_SIGNER;
  const attempt = useRef<AbortController | null>(null);
  const pendingAuth = useRef(Promise.resolve());
  const nextRowId = useRef(2);

  const [auth, setAuth] = useState<AuthState>({ step: "connect" });
  const [links, setLinks] = useState<OwnerLink[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [activity, setActivity] = useState<ActivityPayload | null>(null);
  const [notifications, setNotifications] =
    useState<NotificationsPayload | null>(null);
  const [loadingActivity, setLoadingActivity] = useState(false);

  const [merchantName, setMerchantName] = useState("");
  const [title, setTitle] = useState("");
  const [baseUsdc, setBaseUsdc] = useState("10.00");
  const [earlyEnabled, setEarlyEnabled] = useState(true);
  const [earlyUsdc, setEarlyUsdc] = useState("9.00");
  const [cutoffLocal, setCutoffLocal] = useState("");
  const [expiresLocal, setExpiresLocal] = useState("");
  const [recipients, setRecipients] = useState<RecipientDraft[]>([
    { id: "r1", address: "", label: "Creator", percent: "100" },
  ]);

  const [preparedPublish, setPreparedPublish] =
    useState<PreparedPublish | null>(null);
  const [preparedCancel, setPreparedCancel] = useState<PreparedCancel | null>(
    null,
  );
  const [busyAction, setBusyAction] = useState("");
  const [notice, setNotice] = useState("");
  const [publishedLink, setPublishedLink] = useState<{
    linkId: string;
    sharePath: string;
  } | null>(null);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    setCutoffLocal(toDatetimeLocal(1));
    setExpiresLocal(toDatetimeLocal(24));
  }, []);

  const endSession = useCallback((message = "") => {
    const current = attempt.current;
    if (current) {
      current.abort();
      attempt.current = null;
    }
    setAuth({ step: "connect", ...(message ? { message } : {}) });
    setLinks([]);
    setActivity(null);
    setNotifications(null);
    setPreparedPublish(null);
    setPreparedCancel(null);
    setPublishedLink(null);
    pendingAuth.current = pendingAuth.current.then(logoutServer);
  }, []);

  function startConnect() {
    const controller = new AbortController();
    attempt.current = controller;
    setAuth({ step: "busy", message: "Waiting for wallet access…" });
    pendingAuth.current = pendingAuth.current.then(async () => {
      try {
        await logoutServer();
        const { connect } = await import("../../lib/wallet-login");
        if (controller.signal.aborted) return;
        const wallet = await connect(controller.signal);
        if (!controller.signal.aborted) setAuth({ step: "sign", wallet });
      } catch (error: unknown) {
        if (!controller.signal.aborted) {
          const msg =
            error instanceof Error
              ? error.message
              : "Could not connect wallet on Stellar Testnet.";
          endSession(msg);
        }
      }
    });
  }

  function confirmSignIn(wallet: WalletHandle) {
    const signal = attempt.current?.signal;
    if (!signal || !signer) return;
    setAuth({
      step: "busy",
      message: "Review the sign-in request in your wallet…",
    });
    pendingAuth.current = pendingAuth.current.then(async () => {
      try {
        const { login } = await import("../../lib/wallet-login");
        const session = await login(
          wallet,
          wallet.identity,
          signer,
          location.hostname,
          undefined,
          signal,
        );
        if (!signal.aborted) {
          setAuth({ step: "ready", wallet, session });
          setRecipients((prev) =>
            prev.map((row, i) =>
              i === 0 && !row.address
                ? { ...row, address: wallet.identity.account }
                : row,
            ),
          );
          setAnnouncement("Signed in to Novo workspace.");
        }
      } catch {
        if (!signal.aborted) {
          endSession(
            "Sign-in cancelled or verification failed. No transaction was submitted.",
          );
        }
      }
    });
  }

  const fetchLinks = useCallback(
    async (wallet: WalletHandle) => {
      setLoadingLinks(true);
      try {
        const response = await fetch("/api/workspace/links", {
          cache: "no-store",
          redirect: "error",
          headers: {
            "X-Novo-Account": wallet.identity.account,
            "X-Novo-Network": wallet.identity.network,
          },
        });
        if (response.status === 401) {
          endSession("Session expired. Sign in again.");
          return;
        }
        if (!response.ok) return;
        const data = (await response.json()) as { links: OwnerLink[] };
        setLinks(data.links);
      } finally {
        setLoadingLinks(false);
      }
    },
    [endSession],
  );

  const fetchActivityAndNotices = useCallback(
    async (wallet: WalletHandle, filter: ActivityFilter) => {
      setLoadingActivity(true);
      try {
        const headers = {
          "X-Novo-Account": wallet.identity.account,
          "X-Novo-Network": wallet.identity.network,
        };
        const [actRes, notifRes] = await Promise.all([
          fetch(`/api/workspace/activity?status=${filter}`, {
            cache: "no-store",
            redirect: "error",
            headers,
          }),
          fetch("/api/workspace/notifications", {
            cache: "no-store",
            redirect: "error",
            headers,
          }),
        ]);
        if (actRes.status === 401 || notifRes.status === 401) {
          endSession("Session expired. Sign in again.");
          return;
        }
        if (actRes.ok) {
          setActivity((await actRes.json()) as ActivityPayload);
        }
        if (notifRes.ok) {
          setNotifications((await notifRes.json()) as NotificationsPayload);
        }
      } finally {
        setLoadingActivity(false);
      }
    },
    [endSession],
  );

  async function handleMarkRead(id: string) {
    if (auth.step !== "ready") return;
    const response = await fetch(
      `/api/workspace/notifications/${encodeURIComponent(id)}/read`,
      {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Novo-Account": auth.wallet.identity.account,
          "X-Novo-Network": auth.wallet.identity.network,
        },
        body: "{}",
      },
    );
    if (response.status === 401) {
      endSession("Session expired. Sign in again.");
      return;
    }
    if (response.ok) {
      await fetchActivityAndNotices(auth.wallet, activityFilter);
      setAnnouncement("Notification marked read.");
    }
  }

  useEffect(() => {
    if (auth.step !== "ready") return;
    const { wallet, session } = auth;
    void fetchLinks(wallet);
    void fetchActivityAndNotices(wallet, activityFilter);
    let stopped = false;
    let running = false;
    async function check() {
      if (running || stopped) return;
      running = true;
      try {
        await session.check();
      } catch {
        if (!stopped)
          endSession("Session ended or wallet changed. Sign in again.");
      } finally {
        running = false;
      }
    }
    const timer = setInterval(check, 5000);
    window.addEventListener("focus", check);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [auth, fetchLinks, fetchActivityAndNotices, activityFilter, endSession]);

  const preview = useMemo(() => {
    const errors: string[] = [];
    const base = parseUsdcSafe(baseUsdc);
    if (!base) errors.push("Enter a positive base price (up to 7 decimals).");
    const earlyAmount = earlyEnabled ? parseUsdcSafe(earlyUsdc) : null;
    if (earlyEnabled && !earlyAmount) {
      errors.push("Enter a positive early-bird price (up to 7 decimals).");
    }
    if (base && earlyAmount && earlyAmount >= base) {
      errors.push("Early-bird price must be lower than the base price.");
    }
    const expiresMs = expiresLocal ? Date.parse(expiresLocal) : NaN;
    const cutoffMs =
      earlyEnabled && cutoffLocal ? Date.parse(cutoffLocal) : NaN;
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
      errors.push("Expiry must be in the future.");
    }
    if (
      earlyEnabled &&
      (!Number.isFinite(cutoffMs) || cutoffMs <= Date.now())
    ) {
      errors.push("Early-bird cutoff must be in the future.");
    }
    if (
      earlyEnabled &&
      Number.isFinite(cutoffMs) &&
      Number.isFinite(expiresMs) &&
      cutoffMs >= expiresMs
    ) {
      errors.push("Early-bird cutoff must be strictly before expiry.");
    }
    if (recipients.length < 1 || recipients.length > 16) {
      errors.push("Direct links allow 1 to 16 payout destinations.");
    }

    const seen = new Set<string>();
    const bpsList: number[] = [];
    for (const row of recipients) {
      const addr = row.address.trim();
      if (!STELLAR_PUB_RE.test(addr)) {
        errors.push("Each recipient must be a valid Stellar address (G…).");
        break;
      }
      if (seen.has(addr)) {
        errors.push("Duplicate recipient addresses are not allowed.");
        break;
      }
      seen.add(addr);
      const bps = parsePercentBps(row.percent);
      if (!bps) {
        errors.push("Each share must be between 0.01% and 100%.");
        break;
      }
      bpsList.push(bps);
    }
    const bpsSum = bpsList.reduce((acc, n) => acc + n, 0);
    if (bpsList.length === recipients.length && bpsSum !== 10_000) {
      errors.push(
        `Shares must add up to 100% (currently ${(bpsSum / 100).toFixed(2)}%).`,
      );
    }

    let baseCredits: bigint[] = [];
    let earlyCredits: bigint[] = [];
    if (errors.length === 0 && base && bpsList.length === recipients.length) {
      baseCredits = allocate(base, bpsList);
      if (baseCredits.some((c) => c <= 0n)) {
        errors.push("Base price is too small for the selected split.");
      }
      if (earlyAmount) {
        earlyCredits = allocate(earlyAmount, bpsList);
        if (earlyCredits.some((c) => c <= 0n)) {
          errors.push("Early-bird price is too small for the selected split.");
        }
      }
    }

    return {
      errors,
      base,
      earlyAmount,
      cutoffSec: Number.isFinite(cutoffMs) ? Math.floor(cutoffMs / 1000) : null,
      expiresSec: Number.isFinite(expiresMs)
        ? Math.floor(expiresMs / 1000)
        : null,
      bpsList,
      baseCredits,
      earlyCredits,
    };
  }, [
    baseUsdc,
    earlyEnabled,
    earlyUsdc,
    cutoffLocal,
    expiresLocal,
    recipients,
  ]);

  function addRecipient() {
    if (recipients.length >= 16) return;
    const id = `r${nextRowId.current++}`;
    setPreparedPublish(null);
    setRecipients((prev) => [
      ...prev,
      {
        id,
        address: "",
        label: "",
        percent: "",
      },
    ]);
  }

  function updateRecipient(id: string, patch: Partial<RecipientDraft>) {
    setPreparedPublish(null);
    setRecipients((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  function removeRecipient(id: string) {
    if (recipients.length <= 1) return;
    setPreparedPublish(null);
    setRecipients((prev) => prev.filter((row) => row.id !== id));
  }

  async function handleSimulatePublish() {
    if (auth.step !== "ready") return;
    if (!merchantName.trim() || !title.trim()) {
      setNotice("Enter both merchant name and quote title.");
      return;
    }
    if (
      preview.errors.length > 0 ||
      !preview.base ||
      !preview.expiresSec ||
      (earlyEnabled && (!preview.earlyAmount || !preview.cutoffSec))
    ) {
      setNotice(preview.errors[0] ?? "Review invalid terms before simulating.");
      return;
    }
    setBusyAction("prepare-publish");
    setNotice("");
    setPreparedPublish(null);
    setPublishedLink(null);
    try {
      const response = await fetch("/api/workspace/links/prepare-publish", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Novo-Account": auth.wallet.identity.account,
          "X-Novo-Network": auth.wallet.identity.network,
        },
        body: JSON.stringify({
          merchantName: merchantName.trim(),
          title: title.trim(),
          base: preview.base.toString(),
          ...(earlyEnabled && preview.earlyAmount && preview.cutoffSec
            ? {
                early: {
                  amount: preview.earlyAmount.toString(),
                  cutoff: preview.cutoffSec.toString(),
                },
              }
            : {}),
          expiresAt: preview.expiresSec.toString(),
          recipients: recipients.map((r, i) => ({
            address: r.address.trim(),
            bps: preview.bpsList[i] ?? 0,
          })),
        }),
      });
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response
        .json()
        .catch(() => ({}))) as PreparedPublish & {
        error?: string;
      };
      if (!response.ok) {
        setNotice(body.error ?? "Simulation failed. Check your link terms.");
        return;
      }
      setPreparedPublish(body);
      setAnnouncement(
        `Publication simulated. Estimated network fee ${formatXlm(body.networkFeeStroops)} XLM.`,
      );
    } catch {
      setNotice("Could not reach Stellar Testnet to simulate publication.");
    } finally {
      setBusyAction("");
    }
  }

  async function handleSignPublish() {
    if (auth.step !== "ready" || !preparedPublish) return;
    setBusyAction("submit-publish");
    setNotice("");
    try {
      let signedXdr: string;
      try {
        signedXdr = await auth.wallet.sign(preparedPublish.xdr);
      } catch {
        setNotice("Signature cancelled. No link was published.");
        setAnnouncement("Signature cancelled.");
        return;
      }
      const recipientLabels: Record<string, string> = {};
      for (const row of recipients) {
        const label = row.label.trim();
        if (label) recipientLabels[row.address.trim()] = label;
      }
      const response = await fetch("/api/workspace/links/submit-publish", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Novo-Account": auth.wallet.identity.account,
          "X-Novo-Network": auth.wallet.identity.network,
        },
        body: JSON.stringify({
          signedXdr,
          merchantName: merchantName.trim(),
          title: title.trim(),
          recipientLabels,
        }),
      });
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        status?: string;
        linkId?: string;
        sharePath?: string;
        txHash?: string;
        error?: string;
      };
      if (body.status === "confirmed" && body.linkId && body.sharePath) {
        setPublishedLink({ linkId: body.linkId, sharePath: body.sharePath });
        setPreparedPublish(null);
        setAnnouncement(`Published direct link #${body.linkId}.`);
        await fetchLinks(auth.wallet);
        return;
      }
      if (response.status === 202) {
        setPreparedPublish(null);
        setNotice(
          `Publication pending confirmation on Testnet (${body.txHash ?? "unknown"}).`,
        );
        return;
      }
      setNotice(body.error ?? "Publication failed on Testnet.");
    } finally {
      setBusyAction("");
    }
  }

  async function handlePrepareCancel(linkId: string) {
    if (auth.step !== "ready") return;
    setBusyAction(`prepare-cancel-${linkId}`);
    setNotice("");
    setPreparedCancel(null);
    try {
      const response = await fetch("/api/workspace/links/prepare-cancel", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Novo-Account": auth.wallet.identity.account,
          "X-Novo-Network": auth.wallet.identity.network,
        },
        body: JSON.stringify({ linkId }),
      });
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as Omit<
        PreparedCancel,
        "linkId"
      > & { error?: string };
      if (!response.ok) {
        setNotice(body.error ?? "Could not prepare cancellation.");
        return;
      }
      setPreparedCancel({ ...body, linkId });
    } finally {
      setBusyAction("");
    }
  }

  async function handleSignCancel() {
    if (auth.step !== "ready" || !preparedCancel) return;
    setBusyAction(`submit-cancel-${preparedCancel.linkId}`);
    setNotice("");
    try {
      let signedXdr: string;
      try {
        signedXdr = await auth.wallet.sign(preparedCancel.xdr);
      } catch {
        setNotice("Signature cancelled. Link remains open.");
        return;
      }
      const response = await fetch("/api/workspace/links/submit-cancel", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Novo-Account": auth.wallet.identity.account,
          "X-Novo-Network": auth.wallet.identity.network,
        },
        body: JSON.stringify({
          linkId: preparedCancel.linkId,
          signedXdr,
        }),
      });
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        status?: string;
        error?: string;
      };
      if (body.status === "confirmed") {
        setPreparedCancel(null);
        setNotice(`Link #${preparedCancel.linkId} cancelled on Testnet.`);
        await fetchLinks(auth.wallet);
        return;
      }
      setNotice(body.error ?? "Could not confirm cancellation yet.");
    } finally {
      setBusyAction("");
    }
  }

  return (
    <div className="ws-page">
      <div className="ws-shell">
        <header className="ws-header">
          <Link className="ws-brand" href="/" aria-label="Novo home">
            <Image src={logo} alt="Novo" width={114} height={34} unoptimized />
          </Link>
          <div className="ws-header-right">
            <span className="nv-label">Workspace / Stellar Testnet</span>
            {auth.step === "ready" && (
              <button
                className="nv-button"
                data-kind="outline"
                type="button"
                onClick={() => endSession("Signed out.")}
              >
                Sign out
              </button>
            )}
          </div>
        </header>

        <div className="ws-sr-only" aria-live="polite" role="status">
          {announcement}
        </div>

        {auth.step !== "ready" && (
          <main className="ws-panel" data-surface="white">
            <h1 className="nv-title">Direct links workspace</h1>
            {auth.step === "connect" && (
              <>
                {auth.message && <p className="ws-error">{auth.message}</p>}
                <p className="nv-muted">
                  Connect your wallet and sign a one-time SEP-10 challenge to
                  publish and manage your direct payment links. This proves
                  wallet control only and moves no funds.
                </p>
                {signer ? (
                  <div className="ws-actions">
                    <button
                      className="nv-button"
                      type="button"
                      onClick={startConnect}
                    >
                      Connect Varial (Freighter)
                    </button>
                  </div>
                ) : (
                  <p className="ws-error">
                    Testnet sign-in is not configured on this server.
                  </p>
                )}
              </>
            )}
            {auth.step === "busy" && <p>{auth.message}</p>}
            {auth.step === "sign" && (
              <>
                <code className="ws-code">{auth.wallet.identity.account}</code>
                <p className="nv-muted">
                  Sign the challenge for {location.hostname}. No payment or
                  network fee is charged.
                </p>
                <div className="ws-actions">
                  <button
                    className="nv-button"
                    type="button"
                    onClick={() => confirmSignIn(auth.wallet)}
                  >
                    Sign in on Testnet
                  </button>
                  <button
                    className="nv-button"
                    data-kind="outline"
                    type="button"
                    onClick={() => endSession()}
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </main>
        )}

        {auth.step === "ready" && (
          <main className="ws-main">
            <section className="ws-panel" data-surface="white">
              <div className="ws-row">
                <h1 className="nv-title">Verified activity &amp; income</h1>
                <button
                  className="nv-button"
                  data-kind="outline"
                  type="button"
                  disabled={loadingActivity}
                  onClick={() =>
                    void fetchActivityAndNotices(auth.wallet, activityFilter)
                  }
                >
                  {loadingActivity ? "Refreshing…" : "Refresh activity"}
                </button>
              </div>

              {activity?.cursor === null && (
                <div className="ws-notice">
                  <span className="nv-label">Index pending</span>
                  <p className="nv-muted">
                    No reconciled snapshot yet. Run the reconciliation worker to
                    rebuild verified history from Stellar Testnet.
                  </p>
                </div>
              )}

              {activity?.cursor?.retentionGap && (
                <div className="ws-notice">
                  <span className="nv-status" data-state="error">
                    Retention gap · Totals may be incomplete
                  </span>
                  <p className="nv-muted">
                    {activity.cursor.gapReason ??
                      "History fell behind the available ledger window."}
                  </p>
                  <p className="ws-fine">
                    Last verified ledger #{activity.cursor.lastVerifiedLedger}
                  </p>
                </div>
              )}

              {activity?.cursor && !activity.cursor.retentionGap && (
                <p className="ws-fine">
                  Last verified ledger #{activity.cursor.lastVerifiedLedger} ·
                  Scanned through link #{activity.cursor.lastScannedId}
                </p>
              )}

              <div className="ws-metrics">
                <div className="ws-metric">
                  <span className="nv-label">Personal received</span>
                  <strong className="nv-money">
                    {activity
                      ? formatStroops(activity.totals.personalReceived)
                      : "0.00"}
                  </strong>
                  <span className="ws-fine">USDC credited to you</span>
                </div>
                <div className="ws-metric">
                  <span className="nv-label">Team gross managed</span>
                  <strong className="nv-money">
                    {activity
                      ? formatStroops(activity.totals.teamGrossManaged)
                      : "0.00"}
                  </strong>
                  <span className="ws-fine">USDC across links you own</span>
                </div>
                <div className="ws-metric">
                  <span className="nv-label">Held in escrow</span>
                  <strong className="nv-money">0.00</strong>
                  <span className="ws-fine">USDC protected</span>
                </div>
                <div className="ws-metric">
                  <span className="nv-label">Novo fees</span>
                  <strong className="nv-money">0.00</strong>
                  <span className="ws-fine">USDC Testnet pilot</span>
                </div>
              </div>

              <div
                className="ws-filters"
                role="group"
                aria-label="Status filter"
              >
                {ACTIVITY_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    className="nv-button ws-filter-btn"
                    data-kind={activityFilter === f.id ? undefined : "outline"}
                    type="button"
                    aria-pressed={activityFilter === f.id}
                    onClick={() => setActivityFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {activity && activity.items.length === 0 && (
                <p className="nv-muted">
                  No verified settlements match this filter yet.
                </p>
              )}

              {activity && activity.items.length > 0 && (
                <div>
                  {activity.items.map((item) => (
                    <article className="ws-activity-item" key={item.onChainId}>
                      <div className="ws-row">
                        <div className="ws-stack">
                          <strong>
                            #{item.onChainId} ·{" "}
                            {item.title ?? `Direct link #${item.onChainId}`}
                          </strong>
                          <span className="ws-fine">
                            {item.merchantName ?? "Direct payment"} ·{" "}
                            {item.role === "owner" ? "Owner" : "Collaborator"}
                          </span>
                        </div>
                        <span
                          className="nv-status"
                          data-state={
                            item.status === "paid"
                              ? "success"
                              : item.status === "cancelled" ||
                                  item.status === "expired"
                                ? "error"
                                : "neutral"
                          }
                        >
                          {item.status}
                        </span>
                      </div>

                      <div className="ws-row">
                        <span className="ws-fine">
                          Gross: {formatStroops(item.grossPrice)} USDC · Your
                          credit: {formatStroops(item.ownCredit)} USDC
                          {item.ownBps !== undefined
                            ? ` (${(item.ownBps / 100).toFixed(2).replace(/\.00$/, "")}%)`
                            : ""}
                        </span>
                        <span className="ws-fine">
                          Ledger #{item.verifiedLedger}
                        </span>
                      </div>

                      {item.role === "owner" &&
                        item.allCredits &&
                        item.allCredits.length > 0 && (
                          <details className="ws-details">
                            <summary>
                              <span>Team distribution</span>
                              <span className="nv-label">
                                {item.allCredits.length}
                              </span>
                            </summary>
                            <ul className="ws-preview-list">
                              {item.allCredits.map((credit) => (
                                <li key={credit.position}>
                                  <div className="ws-row">
                                    <span>
                                      {credit.label ||
                                        `Destination ${credit.position + 1}`}{" "}
                                      ·{" "}
                                      {(credit.bps / 100)
                                        .toFixed(2)
                                        .replace(/\.00$/, "")}
                                      %
                                    </span>
                                    <strong>
                                      {formatStroops(credit.amount)} USDC
                                    </strong>
                                  </div>
                                  <code className="ws-code nv-muted">
                                    {credit.recipient}
                                  </code>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}

                      <div className="ws-actions">
                        <a
                          className="nv-button"
                          data-kind="outline"
                          href={`/pay/${item.onChainId}`}
                        >
                          Open receipt
                        </a>
                        {item.txHash && (
                          <a
                            className="nv-button"
                            data-kind="outline"
                            href={`https://stellar.expert/explorer/testnet/tx/${item.txHash}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            View tx
                          </a>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="ws-panel" data-surface="white">
              <div className="ws-row">
                <h2 className="nv-title">Private notifications</h2>
                <span
                  className="nv-status"
                  data-state={
                    (notifications?.unreadCount ?? 0) > 0
                      ? "pending"
                      : "neutral"
                  }
                >
                  {notifications?.unreadCount ?? 0} unread
                </span>
              </div>
              {(!notifications || notifications.notifications.length === 0) && (
                <p className="nv-muted">No notifications yet.</p>
              )}
              {notifications && notifications.notifications.length > 0 && (
                <div>
                  {notifications.notifications.map((noticeItem) => (
                    <article className="ws-notif-item" key={noticeItem.id}>
                      <div className="ws-row">
                        <span>{describeNotice(noticeItem)}</span>
                        {!noticeItem.read && (
                          <button
                            className="nv-button"
                            data-kind="outline"
                            type="button"
                            onClick={() => void handleMarkRead(noticeItem.id)}
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                      <span className="ws-fine">
                        {formatUnix(
                          Math.floor(Date.parse(noticeItem.createdAt) / 1000),
                        )}
                        {noticeItem.read ? " · Read" : ""}
                      </span>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <div className="ws-grid">
              <section className="ws-panel" data-surface="white">
                <div className="ws-row">
                  <h2 className="nv-title">New direct link</h2>
                  <span className="nv-status" data-state="neutral">
                    1–16 destinations
                  </span>
                </div>

                {notice && (
                  <div className="ws-notice">
                    <strong>{notice}</strong>
                  </div>
                )}

                {publishedLink && (
                  <div className="ws-notice">
                    <span className="nv-status" data-state="success">
                      Published #{publishedLink.linkId}
                    </span>
                    <code className="ws-code">
                      {typeof window !== "undefined"
                        ? `${window.location.origin}${publishedLink.sharePath}`
                        : publishedLink.sharePath}
                    </code>
                    <div className="ws-actions">
                      <a
                        className="nv-button"
                        href={publishedLink.sharePath}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open checkout
                      </a>
                      <button
                        className="nv-button"
                        data-kind="outline"
                        type="button"
                        onClick={() => {
                          const url = `${window.location.origin}${publishedLink.sharePath}`;
                          void navigator.clipboard?.writeText(url);
                          setAnnouncement("Checkout link copied.");
                        }}
                      >
                        Copy link
                      </button>
                    </div>
                  </div>
                )}

                <div className="ws-fields-2">
                  <div className="ws-field-group">
                    <label htmlFor="ws-merchant">Merchant name</label>
                    <input
                      id="ws-merchant"
                      className="nv-field"
                      value={merchantName}
                      maxLength={80}
                      placeholder="Studio Norte"
                      onChange={(e) => {
                        setMerchantName(e.target.value);
                        setPreparedPublish(null);
                      }}
                    />
                  </div>
                  <div className="ws-field-group">
                    <label htmlFor="ws-title">Quote title</label>
                    <input
                      id="ws-title"
                      className="nv-field"
                      value={title}
                      maxLength={120}
                      placeholder="Brand Sprint"
                      onChange={(e) => {
                        setTitle(e.target.value);
                        setPreparedPublish(null);
                      }}
                    />
                  </div>
                </div>

                <div className="ws-fields-2">
                  <div className="ws-field-group">
                    <label htmlFor="ws-base">Base price (USDC)</label>
                    <input
                      id="ws-base"
                      className="nv-field"
                      inputMode="decimal"
                      value={baseUsdc}
                      onChange={(e) => {
                        setBaseUsdc(e.target.value);
                        setPreparedPublish(null);
                      }}
                    />
                  </div>
                  <div className="ws-field-group">
                    <label htmlFor="ws-expires">Expires (local time)</label>
                    <input
                      id="ws-expires"
                      className="nv-field"
                      type="datetime-local"
                      value={expiresLocal}
                      onChange={(e) => {
                        setExpiresLocal(e.target.value);
                        setPreparedPublish(null);
                      }}
                    />
                  </div>
                </div>

                <label className="nv-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={earlyEnabled}
                    onChange={(e) => {
                      setEarlyEnabled(e.target.checked);
                      setPreparedPublish(null);
                    }}
                  />
                  Include early-bird discount price
                </label>

                {earlyEnabled && (
                  <div className="ws-fields-2">
                    <div className="ws-field-group">
                      <label htmlFor="ws-early">Early price (USDC)</label>
                      <input
                        id="ws-early"
                        className="nv-field"
                        inputMode="decimal"
                        value={earlyUsdc}
                        onChange={(e) => {
                          setEarlyUsdc(e.target.value);
                          setPreparedPublish(null);
                        }}
                      />
                    </div>
                    <div className="ws-field-group">
                      <label htmlFor="ws-cutoff">
                        Early cutoff (local time)
                      </label>
                      <input
                        id="ws-cutoff"
                        className="nv-field"
                        type="datetime-local"
                        value={cutoffLocal}
                        onChange={(e) => {
                          setCutoffLocal(e.target.value);
                          setPreparedPublish(null);
                        }}
                      />
                    </div>
                  </div>
                )}

                <hr className="ws-rule" />

                <div className="ws-row">
                  <span className="nv-label">Payout destinations</span>
                  <button
                    className="nv-button"
                    data-kind="outline"
                    type="button"
                    disabled={recipients.length >= 16}
                    onClick={addRecipient}
                  >
                    + Add recipient ({recipients.length}/16)
                  </button>
                </div>

                <div className="ws-stack">
                  {recipients.map((row, idx) => (
                    <div className="ws-recipient" key={row.id}>
                      <div className="ws-row">
                        <span className="nv-label">Destination {idx + 1}</span>
                        <div className="ws-actions">
                          {idx === 0 && (
                            <button
                              className="nv-button"
                              data-kind="outline"
                              type="button"
                              onClick={() =>
                                updateRecipient(row.id, {
                                  address: auth.wallet.identity.account,
                                })
                              }
                            >
                              Use my address
                            </button>
                          )}
                          {recipients.length > 1 && (
                            <button
                              className="nv-button"
                              data-kind="outline"
                              type="button"
                              onClick={() => removeRecipient(row.id)}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="ws-field-group">
                        <label htmlFor={`addr-${row.id}`}>
                          Stellar address
                        </label>
                        <input
                          id={`addr-${row.id}`}
                          className="nv-field ws-code"
                          value={row.address}
                          placeholder="G…"
                          onChange={(e) =>
                            updateRecipient(row.id, { address: e.target.value })
                          }
                        />
                      </div>
                      <div className="ws-recipient-meta">
                        <div className="ws-field-group">
                          <label htmlFor={`label-${row.id}`}>
                            Private label (workspace only)
                          </label>
                          <input
                            id={`label-${row.id}`}
                            className="nv-field"
                            value={row.label}
                            maxLength={60}
                            placeholder="Not shown on public checkout"
                            onChange={(e) =>
                              updateRecipient(row.id, { label: e.target.value })
                            }
                          />
                        </div>
                        <div className="ws-field-group">
                          <label htmlFor={`pct-${row.id}`}>Share (%)</label>
                          <input
                            id={`pct-${row.id}`}
                            className="nv-field"
                            inputMode="decimal"
                            value={row.percent}
                            placeholder="70"
                            onChange={(e) =>
                              updateRecipient(row.id, {
                                percent: e.target.value,
                              })
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <hr className="ws-rule" />

                {preview.errors.length > 0 && (
                  <div className="ws-stack">
                    {preview.errors.map((err) => (
                      <p className="ws-error" key={err}>
                        {err}
                      </p>
                    ))}
                  </div>
                )}

                {preview.errors.length === 0 && preview.base && (
                  <div className="ws-notice">
                    <span className="nv-label">Split preview</span>
                    {recipients.length === 2 && (
                      <div className="nv-split" aria-hidden="true">
                        <div
                          style={{
                            width: `${(preview.bpsList[0] ?? 0) / 100}%`,
                          }}
                        >
                          {((preview.bpsList[0] ?? 0) / 100)
                            .toFixed(2)
                            .replace(/\.00$/, "")}
                          %
                        </div>
                        <div
                          style={{
                            width: `${(preview.bpsList[1] ?? 0) / 100}%`,
                          }}
                        >
                          {((preview.bpsList[1] ?? 0) / 100)
                            .toFixed(2)
                            .replace(/\.00$/, "")}
                          %
                        </div>
                      </div>
                    )}
                    <ul className="ws-preview-list">
                      {recipients.map((row, idx) => (
                        <li key={row.id}>
                          <div className="ws-row">
                            <strong>
                              {row.label.trim() || `Destination ${idx + 1}`}
                            </strong>
                            <span>
                              {earlyEnabled &&
                              preview.earlyCredits[idx] !== undefined
                                ? `${formatStroops(preview.earlyCredits[idx])} early / `
                                : ""}
                              {preview.baseCredits[idx] !== undefined
                                ? `${formatStroops(preview.baseCredits[idx])} USDC base`
                                : ""}
                            </span>
                          </div>
                          <code className="ws-code nv-muted">
                            {row.address.trim()}
                          </code>
                        </li>
                      ))}
                    </ul>
                    {preview.cutoffSec && earlyEnabled && (
                      <p className="ws-fine">
                        Early cutoff: {formatUnix(preview.cutoffSec)}
                      </p>
                    )}
                    {preview.expiresSec && (
                      <p className="ws-fine">
                        Expires: {formatUnix(preview.expiresSec)}
                      </p>
                    )}
                    <p className="ws-fine">
                      Public checkout shows full destination addresses and exact
                      amounts, never private labels.
                    </p>
                  </div>
                )}

                <div className="ws-actions">
                  <button
                    className="nv-button"
                    type="button"
                    disabled={!!busyAction || preview.errors.length > 0}
                    onClick={handleSimulatePublish}
                  >
                    {busyAction === "prepare-publish"
                      ? "Simulating…"
                      : "Simulate publication"}
                  </button>
                </div>

                {preparedPublish && (
                  <div className="ws-notice">
                    <span className="nv-label">
                      Ready to publish on Testnet
                    </span>
                    <div className="ws-row">
                      <span>Predicted link ID</span>
                      <strong>#{preparedPublish.predictedLinkId}</strong>
                    </div>
                    <div className="ws-row">
                      <span>Novo fee</span>
                      <strong>0.00 USDC</strong>
                    </div>
                    <div className="ws-row">
                      <span>Estimated network fee</span>
                      <strong>
                        {formatXlm(preparedPublish.networkFeeStroops)} XLM
                      </strong>
                    </div>
                    <div className="ws-actions">
                      <button
                        className="nv-button"
                        type="button"
                        disabled={!!busyAction}
                        onClick={handleSignPublish}
                      >
                        {busyAction === "submit-publish"
                          ? "Submitting…"
                          : "Sign & publish link"}
                      </button>
                      <button
                        className="nv-button"
                        data-kind="outline"
                        type="button"
                        disabled={!!busyAction}
                        onClick={() => setPreparedPublish(null)}
                      >
                        Discard simulation
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <section className="ws-panel" data-surface="white">
                <div className="ws-row">
                  <h2 className="nv-title">Your published links</h2>
                  <button
                    className="nv-button"
                    data-kind="outline"
                    type="button"
                    disabled={loadingLinks}
                    onClick={() => void fetchLinks(auth.wallet)}
                  >
                    {loadingLinks ? "Refreshing…" : "Refresh"}
                  </button>
                </div>

                {links.length === 0 && !loadingLinks && (
                  <p className="nv-muted">
                    No direct links published from this workspace yet.
                  </p>
                )}

                <div>
                  {links.map((item) => (
                    <article className="ws-link-card" key={item.linkId}>
                      <div className="ws-row">
                        <div className="ws-stack">
                          <strong>
                            #{item.linkId} · {item.title}
                          </strong>
                          <span className="ws-fine">{item.merchantName}</span>
                        </div>
                        <span
                          className="nv-status"
                          data-state={
                            item.onChainError
                              ? "error"
                              : item.state === "paid"
                                ? "success"
                                : item.state === "cancelled" ||
                                    item.window === "expired"
                                  ? "error"
                                  : "neutral"
                          }
                        >
                          {item.onChainError
                            ? "Unavailable"
                            : item.state === "open" && item.window === "expired"
                              ? "Expired"
                              : (item.state ?? "Unknown")}
                        </span>
                      </div>

                      {item.state === "paid" && item.paidPrice ? (
                        <div className="ws-row">
                          <span className="ws-fine">Paid</span>
                          <strong>{formatStroops(item.paidPrice)} USDC</strong>
                        </div>
                      ) : item.state === "open" && item.currentPrice ? (
                        <div className="ws-row">
                          <span className="ws-fine">Current price</span>
                          <strong>
                            {formatStroops(item.currentPrice)} USDC
                          </strong>
                        </div>
                      ) : (
                        item.base && (
                          <div className="ws-row">
                            <span className="ws-fine">Base price</span>
                            <strong>{formatStroops(item.base)} USDC</strong>
                          </div>
                        )
                      )}

                      {item.recipients && (
                        <ul className="ws-preview-list">
                          {item.recipients.map((r) => (
                            <li key={r.address}>
                              <div className="ws-row">
                                <span>
                                  {item.recipientLabels[r.address] ||
                                    "Unlabeled"}
                                </span>
                                <span>
                                  {(r.bps / 100)
                                    .toFixed(2)
                                    .replace(/\.00$/, "")}
                                  %
                                </span>
                              </div>
                              <code className="ws-code nv-muted">
                                {r.address}
                              </code>
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="ws-actions">
                        <a
                          className="nv-button"
                          data-kind="outline"
                          href={item.sharePath}
                        >
                          Open checkout
                        </a>
                        {!item.onChainError &&
                          item.state === "open" &&
                          item.window !== "expired" && (
                            <button
                              className="nv-button"
                              data-kind="outline"
                              type="button"
                              disabled={!!busyAction}
                              onClick={() => handlePrepareCancel(item.linkId)}
                            >
                              {busyAction === `prepare-cancel-${item.linkId}`
                                ? "Simulating…"
                                : "Cancel link"}
                            </button>
                          )}
                      </div>

                      {preparedCancel?.linkId === item.linkId && (
                        <div className="ws-notice">
                          <span className="nv-label">
                            Confirm cancellation of #{item.linkId}
                          </span>
                          <div className="ws-row">
                            <span>Estimated network fee</span>
                            <strong>
                              {formatXlm(preparedCancel.networkFeeStroops)} XLM
                            </strong>
                          </div>
                          <div className="ws-actions">
                            <button
                              className="nv-button"
                              type="button"
                              disabled={!!busyAction}
                              onClick={handleSignCancel}
                            >
                              {busyAction === `submit-cancel-${item.linkId}`
                                ? "Submitting…"
                                : "Sign & cancel link"}
                            </button>
                            <button
                              className="nv-button"
                              data-kind="outline"
                              type="button"
                              disabled={!!busyAction}
                              onClick={() => setPreparedCancel(null)}
                            >
                              Keep open
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            </div>
          </main>
        )}
      </div>
    </div>
  );
}
