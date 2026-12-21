"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  STELLAR_ADDR_RE,
  formatBps,
  formatStroops,
  formatUnix,
  formatXlm,
  parsePercentBps,
  parseUsdcSafe,
  previewReleaseBreakdown,
} from "../../lib/escrow-format";
import logo from "../../design/novo.svg";
import { getExplorerTxUrl } from "../../lib/network-config";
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
  hasLockedDelivery?: boolean;
  deliveryPreview?: string;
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

type WorkspaceEscrowSummary = {
  id: string;
  role: "creator" | "client" | "collaborator" | "resolver";
  status: string;
  merchantName: string;
  title: string;
  principal: string;
  heldAmount: string;
  releasedAmount: string;
  returnedAmount: string;
};

type EscrowState = {
  status: "idle" | "ready" | "disabled" | "error";
  heldInEscrow: string;
  agreements: WorkspaceEscrowSummary[];
  loading: boolean;
};

type CriterionDraft = {
  id: string;
  label: string;
  requiredEvidence: string;
};

type MilestoneDraft = {
  id: string;
  title: string;
  amountUsdc: string;
  revisionAllowance: string;
  criteria: CriterionDraft[];
};

type SavedTeamRecipientItem = {
  address: string;
  bps: number;
  label?: string;
};

type SavedTeamItem = {
  id: string;
  network: string;
  name: string;
  recipients: SavedTeamRecipientItem[];
  archived: boolean;
  createdAt: string;
  updatedAt: string;
};

function bpsToPercent(bps: number): string {
  return (bps / 100)
    .toFixed(2)
    .replace(/\.00$/, "")
    .replace(/(\.\d)0$/, "$1");
}

function validateRecipientDrafts(
  drafts: RecipientDraft[],
):
  | { ok: true; recipients: SavedTeamRecipientItem[] }
  | { ok: false; error: string } {
  if (drafts.length < 1 || drafts.length > 16) {
    return { ok: false, error: "Teams require 1 to 16 destinations." };
  }
  const seen = new Set<string>();
  const out: SavedTeamRecipientItem[] = [];
  let sum = 0;
  for (const row of drafts) {
    const address = row.address.trim();
    if (!STELLAR_PUB_RE.test(address)) {
      return {
        ok: false,
        error: "Each recipient must be a valid Stellar address (G…).",
      };
    }
    if (seen.has(address)) {
      return {
        ok: false,
        error: "Duplicate recipient addresses are not allowed.",
      };
    }
    const bps = parsePercentBps(row.percent);
    if (!bps) {
      return { ok: false, error: "Each share must be between 0.01% and 100%." };
    }
    seen.add(address);
    sum += bps;
    const item: SavedTeamRecipientItem = { address, bps };
    const label = row.label.trim();
    if (label) item.label = label;
    out.push(item);
  }
  if (sum !== 10_000) {
    return {
      ok: false,
      error: `Shares must add up to 100% (currently ${(sum / 100).toFixed(2)}%).`,
    };
  }
  return { ok: true, recipients: out };
}

const ESCROW_FEE_BPS = 30n;
const STELLAR_PUB_RE = /^G[A-Z2-7]{55}$/;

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
  const nextEditRowId = useRef(1);
  const nextMilestoneId = useRef(3);
  const nextCriterionId = useRef(3);

  const [auth, setAuth] = useState<AuthState>({ step: "connect" });
  const [links, setLinks] = useState<OwnerLink[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [teams, setTeams] = useState<SavedTeamItem[]>([]);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [newTeamName, setNewTeamName] = useState("");
  const [teamNotice, setTeamNotice] = useState("");
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editTeamName, setEditTeamName] = useState("");
  const [editTeamRecipients, setEditTeamRecipients] = useState<
    RecipientDraft[]
  >([]);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [activity, setActivity] = useState<ActivityPayload | null>(null);
  const [notifications, setNotifications] =
    useState<NotificationsPayload | null>(null);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [escrowState, setEscrowState] = useState<EscrowState>({
    status: "idle",
    heldInEscrow: "0",
    agreements: [],
    loading: false,
  });

  const [creationMode, setCreationMode] = useState<"direct" | "protected">(
    "direct",
  );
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
  const [deliveryUrl, setDeliveryUrl] = useState("");
  const [deliveryPreview, setDeliveryPreview] = useState("");
  const [deliveryNote, setDeliveryNote] = useState("");

  const [clientAddress, setClientAddress] = useState("");
  const [resolverAddress, setResolverAddress] = useState("");
  const [milestones, setMilestones] = useState<MilestoneDraft[]>([
    {
      id: "m1",
      title: "Milestone 1",
      amountUsdc: "5.00",
      revisionAllowance: "2",
      criteria: [
        {
          id: "c1",
          label: "Deliverable link",
          requiredEvidence: "URL or file hash",
        },
      ],
    },
    {
      id: "m2",
      title: "Milestone 2",
      amountUsdc: "5.00",
      revisionAllowance: "2",
      criteria: [
        {
          id: "c2",
          label: "Deliverable link",
          requiredEvidence: "URL or file hash",
        },
      ],
    },
  ]);
  const [createdDraft, setCreatedDraft] = useState<{
    id: string;
    sharePath: string;
    disclosure: string;
  } | null>(null);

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
    setTeams([]);
    setSelectedTeamId("");
    setNewTeamName("");
    setTeamNotice("");
    setEditingTeamId(null);
    setEditTeamName("");
    setEditTeamRecipients([]);
    setActivity(null);
    setNotifications(null);
    setEscrowState({
      status: "idle",
      heldInEscrow: "0",
      agreements: [],
      loading: false,
    });
    setPreparedPublish(null);
    setPreparedCancel(null);
    setPublishedLink(null);
    setCreatedDraft(null);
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

  const fetchEscrow = useCallback(
    async (wallet: WalletHandle) => {
      setEscrowState((prev) => ({ ...prev, loading: true }));
      try {
        const response = await fetch("/api/escrow", {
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
        if (response.status === 503) {
          setEscrowState({
            status: "disabled",
            heldInEscrow: "0",
            agreements: [],
            loading: false,
          });
          return;
        }
        if (!response.ok) {
          setEscrowState((prev) => ({
            ...prev,
            status: "error",
            loading: false,
          }));
          return;
        }
        const data = (await response.json()) as {
          heldInEscrow: string;
          agreements: WorkspaceEscrowSummary[];
        };
        setEscrowState({
          status: "ready",
          heldInEscrow: data.heldInEscrow,
          agreements: data.agreements,
          loading: false,
        });
      } catch {
        setEscrowState((prev) => ({
          ...prev,
          status: "error",
          loading: false,
        }));
      }
    },
    [endSession],
  );

  const fetchTeams = useCallback(
    async (wallet: WalletHandle) => {
      setLoadingTeams(true);
      try {
        const response = await fetch("/api/workspace/teams", {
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
        const data = (await response.json()) as { teams: SavedTeamItem[] };
        setTeams(data.teams);
        setSelectedTeamId((prev) =>
          prev && data.teams.some((t) => t.id === prev)
            ? prev
            : (data.teams[0]?.id ?? ""),
        );
      } finally {
        setLoadingTeams(false);
      }
    },
    [endSession],
  );

  function applySavedTeam(team: SavedTeamItem) {
    const nextRows = team.recipients.map((r) => ({
      id: `r${nextRowId.current++}`,
      address: r.address,
      label: r.label ?? "",
      percent: bpsToPercent(r.bps),
    }));
    setRecipients(nextRows);
    setPreparedPublish(null);
    setCreatedDraft(null);
    setSelectedTeamId(team.id);
    setTeamNotice(
      `Applied team "${team.name}" (${nextRows.length} destinations).`,
    );
    setAnnouncement(`Applied saved team ${team.name}.`);
  }

  async function handleSaveCurrentTeam() {
    if (auth.step !== "ready") return;
    const name = newTeamName.trim();
    if (!name) {
      setTeamNotice("Enter a team name before saving.");
      return;
    }
    const validated = validateRecipientDrafts(recipients);
    if (!validated.ok) {
      setTeamNotice(validated.error);
      return;
    }
    setBusyAction("save-team");
    setTeamNotice("");
    try {
      const response = await fetch("/api/workspace/teams", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Novo-Account": auth.wallet.identity.account,
          "X-Novo-Network": auth.wallet.identity.network,
        },
        body: JSON.stringify({
          name,
          recipients: validated.recipients,
        }),
      });
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        team?: SavedTeamItem;
        error?: string;
      };
      if (!response.ok || !body.team) {
        setTeamNotice(body.error ?? "Could not save team.");
        return;
      }
      setNewTeamName("");
      setSelectedTeamId(body.team.id);
      setTeamNotice(`Saved team "${body.team.name}".`);
      setAnnouncement(`Saved team ${body.team.name}.`);
      await fetchTeams(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

  function startEditTeam(team: SavedTeamItem) {
    const rows = team.recipients.map((r) => ({
      id: `er${nextEditRowId.current++}`,
      address: r.address,
      label: r.label ?? "",
      percent: bpsToPercent(r.bps),
    }));
    setEditingTeamId(team.id);
    setEditTeamName(team.name);
    setEditTeamRecipients(rows);
    setTeamNotice("");
  }

  function addEditTeamRecipient() {
    if (editTeamRecipients.length >= 16) return;
    const id = `er${nextEditRowId.current++}`;
    setEditTeamRecipients((prev) => [
      ...prev,
      { id, address: "", label: "", percent: "" },
    ]);
  }

  function updateEditTeamRecipient(id: string, patch: Partial<RecipientDraft>) {
    setEditTeamRecipients((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  function removeEditTeamRecipient(id: string) {
    if (editTeamRecipients.length <= 1) return;
    setEditTeamRecipients((prev) => prev.filter((row) => row.id !== id));
  }

  async function handleUpdateTeam(teamId: string) {
    if (auth.step !== "ready") return;
    const name = editTeamName.trim();
    if (!name) {
      setTeamNotice("Enter a team name before saving changes.");
      return;
    }
    const validated = validateRecipientDrafts(editTeamRecipients);
    if (!validated.ok) {
      setTeamNotice(validated.error);
      return;
    }
    setBusyAction(`edit-team-${teamId}`);
    setTeamNotice("");
    try {
      const response = await fetch(
        `/api/workspace/teams/${encodeURIComponent(teamId)}`,
        {
          method: "PATCH",
          cache: "no-store",
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            "X-Novo-Account": auth.wallet.identity.account,
            "X-Novo-Network": auth.wallet.identity.network,
          },
          body: JSON.stringify({
            name,
            recipients: validated.recipients,
          }),
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        team?: SavedTeamItem;
        error?: string;
      };
      if (!response.ok || !body.team) {
        setTeamNotice(body.error ?? "Could not update team.");
        return;
      }
      setEditingTeamId(null);
      setEditTeamName("");
      setEditTeamRecipients([]);
      setTeamNotice(`Updated team "${body.team.name}".`);
      setAnnouncement(`Updated team ${body.team.name}.`);
      await fetchTeams(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

  async function handleArchiveTeam(team: SavedTeamItem) {
    if (auth.step !== "ready") return;
    setBusyAction(`archive-team-${team.id}`);
    setTeamNotice("");
    try {
      const response = await fetch(
        `/api/workspace/teams/${encodeURIComponent(team.id)}`,
        {
          method: "DELETE",
          cache: "no-store",
          redirect: "error",
          headers: {
            "X-Novo-Account": auth.wallet.identity.account,
            "X-Novo-Network": auth.wallet.identity.network,
          },
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setTeamNotice(body.error ?? "Could not archive team.");
        return;
      }
      if (editingTeamId === team.id) {
        setEditingTeamId(null);
      }
      setTeamNotice(
        `Archived "${team.name}". Published links and agreements stay unchanged.`,
      );
      setAnnouncement(`Archived team ${team.name}.`);
      await fetchTeams(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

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
    void fetchTeams(wallet);
    void fetchActivityAndNotices(wallet, activityFilter);
    void fetchEscrow(wallet);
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
  }, [
    auth,
    fetchLinks,
    fetchTeams,
    fetchActivityAndNotices,
    fetchEscrow,
    activityFilter,
    endSession,
  ]);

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

  const protectedPreview = useMemo(() => {
    const errors: string[] = [];
    const creator = auth.step === "ready" ? auth.wallet.identity.account : "";
    const client = clientAddress.trim();
    const resolver = resolverAddress.trim();

    if (!merchantName.trim() || !title.trim()) {
      errors.push("Enter both merchant name and quote title.");
    }
    if (!STELLAR_ADDR_RE.test(client)) {
      errors.push("Enter a valid client Stellar address (G…).");
    }
    if (!STELLAR_ADDR_RE.test(resolver)) {
      errors.push("Enter a valid 2-of-3 resolver Stellar address (G…).");
    }
    if (
      client &&
      resolver &&
      (client === resolver ||
        (creator && (client === creator || resolver === creator)))
    ) {
      errors.push("Creator, client, and resolver addresses must be distinct.");
    }
    if (milestones.length < 2 || milestones.length > 16) {
      errors.push("Protected agreements require 2 to 16 milestones.");
    }

    const seenRecipients = new Set<string>();
    const splitRecipients: { address: string; bps: number }[] = [];
    for (const row of recipients) {
      const addr = row.address.trim();
      if (!STELLAR_PUB_RE.test(addr)) {
        errors.push("Each recipient must be a valid Stellar address (G…).");
        break;
      }
      if (seenRecipients.has(addr)) {
        errors.push("Duplicate recipient addresses are not allowed.");
        break;
      }
      if (addr === client || addr === resolver) {
        errors.push("Payout recipients cannot overlap client or resolver.");
        break;
      }
      seenRecipients.add(addr);
      const bps = parsePercentBps(row.percent);
      if (!bps) {
        errors.push("Each share must be between 0.01% and 100%.");
        break;
      }
      splitRecipients.push({ address: addr, bps });
    }
    const bpsSum = splitRecipients.reduce((acc, r) => acc + r.bps, 0);
    if (splitRecipients.length === recipients.length && bpsSum !== 10_000) {
      errors.push(
        `Shares must add up to 100% (currently ${(bpsSum / 100).toFixed(2)}%).`,
      );
    }

    const parsedMilestones: {
      id: string;
      title: string;
      amount: bigint;
      revisionAllowance: number;
      criteria: { id: string; label: string; requiredEvidence: string }[];
      escrowFee: bigint;
      teamNet: bigint;
      credits: { address: string; amount: bigint }[];
    }[] = [];
    let principal = 0n;
    let totalEscrowFee = 0n;

    for (const ms of milestones) {
      if (!ms.title.trim()) {
        errors.push("Every milestone requires a title.");
        break;
      }
      const amount = parseUsdcSafe(ms.amountUsdc);
      if (!amount) {
        errors.push("Each milestone needs a positive USDC amount.");
        break;
      }
      const revs = Number(ms.revisionAllowance);
      if (!Number.isInteger(revs) || revs < 0 || revs > 20) {
        errors.push("Revision allowance must be an integer between 0 and 20.");
        break;
      }
      if (ms.criteria.length < 1 || ms.criteria.length > 16) {
        errors.push("Each milestone needs 1 to 16 acceptance criteria.");
        break;
      }
      const criteria: {
        id: string;
        label: string;
        requiredEvidence: string;
      }[] = [];
      let invalidCrit = false;
      for (let i = 0; i < ms.criteria.length; i += 1) {
        const c = ms.criteria[i];
        if (!c || !c.label.trim() || !c.requiredEvidence.trim()) {
          errors.push(
            "Fill in label and required evidence for every criterion.",
          );
          invalidCrit = true;
          break;
        }
        criteria.push({
          id: `c${i + 1}`,
          label: c.label.trim(),
          requiredEvidence: c.requiredEvidence.trim(),
        });
      }
      if (invalidCrit) break;

      const breakdown =
        splitRecipients.length === recipients.length && bpsSum === 10_000
          ? previewReleaseBreakdown(amount, ESCROW_FEE_BPS, splitRecipients)
          : null;
      if (
        splitRecipients.length === recipients.length &&
        bpsSum === 10_000 &&
        !breakdown
      ) {
        errors.push(
          `Milestone "${ms.title.trim()}" is too small after the 0.3% fee for the selected split.`,
        );
        break;
      }
      principal += amount;
      const escrowFee = breakdown?.escrowFee ?? 0n;
      totalEscrowFee += escrowFee;
      parsedMilestones.push({
        id: ms.id,
        title: ms.title.trim(),
        amount,
        revisionAllowance: revs,
        criteria,
        escrowFee,
        teamNet: breakdown?.teamNet ?? 0n,
        credits: breakdown?.credits ?? [],
      });
    }

    return {
      errors,
      principal,
      totalEscrowFee,
      splitRecipients,
      parsedMilestones,
    };
  }, [
    auth,
    clientAddress,
    resolverAddress,
    merchantName,
    title,
    milestones,
    recipients,
  ]);

  function addMilestone() {
    if (milestones.length >= 16) return;
    const msId = `m${nextMilestoneId.current++}`;
    const cId = `c${nextCriterionId.current++}`;
    setCreatedDraft(null);
    setMilestones((prev) => [
      ...prev,
      {
        id: msId,
        title: `Milestone ${prev.length + 1}`,
        amountUsdc: "5.00",
        revisionAllowance: "2",
        criteria: [
          {
            id: cId,
            label: "Deliverable link",
            requiredEvidence: "URL or file hash",
          },
        ],
      },
    ]);
  }

  function updateMilestone(
    id: string,
    patch: Partial<Omit<MilestoneDraft, "criteria">>,
  ) {
    setCreatedDraft(null);
    setMilestones((prev) =>
      prev.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    );
  }

  function removeMilestone(id: string) {
    if (milestones.length <= 2) return;
    setCreatedDraft(null);
    setMilestones((prev) => prev.filter((m) => m.id !== id));
  }

  function addCriterion(milestoneId: string) {
    const cId = `c${nextCriterionId.current++}`;
    setCreatedDraft(null);
    setMilestones((prev) =>
      prev.map((m) =>
        m.id === milestoneId && m.criteria.length < 16
          ? {
              ...m,
              criteria: [
                ...m.criteria,
                { id: cId, label: "", requiredEvidence: "" },
              ],
            }
          : m,
      ),
    );
  }

  function updateCriterion(
    milestoneId: string,
    criterionId: string,
    patch: Partial<CriterionDraft>,
  ) {
    setCreatedDraft(null);
    setMilestones((prev) =>
      prev.map((m) =>
        m.id === milestoneId
          ? {
              ...m,
              criteria: m.criteria.map((c) =>
                c.id === criterionId ? { ...c, ...patch } : c,
              ),
            }
          : m,
      ),
    );
  }

  function removeCriterion(milestoneId: string, criterionId: string) {
    setCreatedDraft(null);
    setMilestones((prev) =>
      prev.map((m) =>
        m.id === milestoneId && m.criteria.length > 1
          ? { ...m, criteria: m.criteria.filter((c) => c.id !== criterionId) }
          : m,
      ),
    );
  }

  async function handleCreateProtectedDraft() {
    if (auth.step !== "ready") return;
    if (escrowState.status === "disabled") {
      setNotice("Protected checkout is disabled for this deployment.");
      return;
    }
    if (
      protectedPreview.errors.length > 0 ||
      protectedPreview.parsedMilestones.length < 2
    ) {
      setNotice(
        protectedPreview.errors[0] ?? "Review invalid protected terms.",
      );
      return;
    }
    setBusyAction("create-protected");
    setNotice("");
    setCreatedDraft(null);
    try {
      const recipientLabels: Record<string, string> = {};
      for (const row of recipients) {
        const label = row.label.trim();
        if (label) recipientLabels[row.address.trim()] = label;
      }
      const response = await fetch("/api/escrow", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Novo-Account": auth.wallet.identity.account,
          "X-Novo-Network": auth.wallet.identity.network,
        },
        body: JSON.stringify({
          clientAddress: clientAddress.trim(),
          resolverAddress: resolverAddress.trim(),
          merchantName: merchantName.trim(),
          title: title.trim(),
          principal: protectedPreview.principal.toString(),
          recipientLabels,
          milestones: protectedPreview.parsedMilestones.map((ms) => ({
            title: ms.title,
            amount: ms.amount.toString(),
            revisionAllowance: ms.revisionAllowance,
            criteria: ms.criteria,
            recipients: protectedPreview.splitRecipients,
          })),
        }),
      });
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        id?: string;
        lockRiskDisclosure?: string;
        error?: string;
      };
      if (!response.ok || !body.id) {
        setNotice(body.error ?? "Could not create protected draft.");
        return;
      }
      setCreatedDraft({
        id: body.id,
        sharePath: `/escrow/${body.id}`,
        disclosure: body.lockRiskDisclosure ?? "",
      });
      setAnnouncement("Protected agreement draft created.");
      await fetchEscrow(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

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
      const trimmedDeliveryUrl = deliveryUrl.trim();
      if (trimmedDeliveryUrl) {
        try {
          if (new URL(trimmedDeliveryUrl).protocol !== "https:") {
            setNotice("Locked deliverable URL must start with https://.");
            return;
          }
        } catch {
          setNotice("Enter a valid https:// URL for the locked deliverable.");
          return;
        }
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
          ...(trimmedDeliveryUrl
            ? {
                deliveryUrl: trimmedDeliveryUrl,
                ...(deliveryPreview.trim()
                  ? { deliveryPreview: deliveryPreview.trim() }
                  : {}),
                ...(deliveryNote.trim()
                  ? { deliveryNote: deliveryNote.trim() }
                  : {}),
              }
            : {}),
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
        setDeliveryUrl("");
        setDeliveryPreview("");
        setDeliveryNote("");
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
                  <strong className="nv-money">
                    {formatStroops(escrowState.heldInEscrow)}
                  </strong>
                  <span className="ws-fine">
                    {escrowState.status === "disabled"
                      ? "Protected checkout disabled"
                      : "USDC held in escrow"}
                  </span>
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
                            href={getExplorerTxUrl(item.txHash)}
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
                  <h2 className="nv-title">
                    {creationMode === "direct"
                      ? "New direct link"
                      : "New protected agreement"}
                  </h2>
                  <span className="nv-status" data-state="neutral">
                    {creationMode === "direct"
                      ? "1–16 destinations"
                      : "2–16 milestones"}
                  </span>
                </div>

                <div
                  className="ws-mode-switch"
                  role="group"
                  aria-label="Payment mode"
                >
                  <button
                    className="nv-button ws-filter-btn"
                    data-kind={
                      creationMode === "direct" ? undefined : "outline"
                    }
                    type="button"
                    aria-pressed={creationMode === "direct"}
                    onClick={() => setCreationMode("direct")}
                  >
                    Direct payment
                  </button>
                  <button
                    className="nv-button ws-filter-btn"
                    data-kind={
                      creationMode === "protected" ? undefined : "outline"
                    }
                    type="button"
                    aria-pressed={creationMode === "protected"}
                    onClick={() => setCreationMode("protected")}
                  >
                    Protected payment
                  </button>
                </div>

                {notice && (
                  <div className="ws-notice">
                    <strong>{notice}</strong>
                  </div>
                )}

                {creationMode === "direct" && publishedLink && (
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

                {creationMode === "protected" && createdDraft && (
                  <div className="ws-notice">
                    <span className="nv-status" data-state="success">
                      Draft created
                    </span>
                    <code className="ws-code">
                      {typeof window !== "undefined"
                        ? `${window.location.origin}${createdDraft.sharePath}`
                        : createdDraft.sharePath}
                    </code>
                    {createdDraft.disclosure && (
                      <p className="ws-fine">{createdDraft.disclosure}</p>
                    )}
                    <div className="ws-actions">
                      <Link className="nv-button" href={createdDraft.sharePath}>
                        Open agreement
                      </Link>
                      <button
                        className="nv-button"
                        data-kind="outline"
                        type="button"
                        onClick={() => {
                          const url = `${window.location.origin}${createdDraft.sharePath}`;
                          void navigator.clipboard?.writeText(url);
                          setAnnouncement("Private agreement link copied.");
                        }}
                      >
                        Copy private link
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

                {creationMode === "direct" ? (
                  <>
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
                  </>
                ) : (
                  <>
                    {escrowState.status === "disabled" && (
                      <div className="ws-notice">
                        <span className="nv-status" data-state="pending">
                          Disabled on this deployment
                        </span>
                        <p className="ws-fine">
                          Protected checkout requires{" "}
                          <code className="ws-code">
                            NOVO_PROTECTED_CHECKOUT_ENABLED=true
                          </code>
                          . You can still preview agreement terms here.
                        </p>
                      </div>
                    )}

                    {(earlyEnabled || expiresLocal) && (
                      <div className="ws-notice">
                        <p className="ws-fine">
                          Direct-only pricing fields (early-bird discount and
                          checkout expiry) are kept in Direct mode and do not
                          apply to milestone escrow.
                        </p>
                      </div>
                    )}

                    <div className="ws-fields-2">
                      <div className="ws-field-group">
                        <label htmlFor="ws-client-addr">
                          Client Stellar address
                        </label>
                        <input
                          id="ws-client-addr"
                          className="nv-field ws-code"
                          placeholder="G…"
                          value={clientAddress}
                          onChange={(e) => {
                            setClientAddress(e.target.value);
                            setCreatedDraft(null);
                          }}
                        />
                      </div>
                      <div className="ws-field-group">
                        <label htmlFor="ws-resolver-addr">
                          Resolver 2-of-3 multisig address
                        </label>
                        <input
                          id="ws-resolver-addr"
                          className="nv-field ws-code"
                          placeholder="G…"
                          value={resolverAddress}
                          onChange={(e) => {
                            setResolverAddress(e.target.value);
                            setCreatedDraft(null);
                          }}
                        />
                      </div>
                    </div>

                    <hr className="ws-rule" />

                    <div className="ws-row">
                      <span className="nv-label">Milestones (2–16)</span>
                      <button
                        className="nv-button"
                        data-kind="outline"
                        type="button"
                        disabled={milestones.length >= 16}
                        onClick={addMilestone}
                      >
                        + Add milestone ({milestones.length}/16)
                      </button>
                    </div>

                    <div className="ws-stack">
                      {milestones.map((ms, msIdx) => (
                        <div className="ws-milestone-card" key={ms.id}>
                          <div className="ws-row">
                            <span className="nv-label">
                              Milestone {msIdx + 1}
                            </span>
                            {milestones.length > 2 && (
                              <button
                                className="nv-button"
                                data-kind="outline"
                                type="button"
                                onClick={() => removeMilestone(ms.id)}
                              >
                                Remove milestone
                              </button>
                            )}
                          </div>
                          <div className="ws-field-group">
                            <label htmlFor={`ms-title-${ms.id}`}>Title</label>
                            <input
                              id={`ms-title-${ms.id}`}
                              className="nv-field"
                              maxLength={80}
                              value={ms.title}
                              onChange={(e) =>
                                updateMilestone(ms.id, {
                                  title: e.target.value,
                                })
                              }
                            />
                          </div>
                          <div className="ws-fields-2">
                            <div className="ws-field-group">
                              <label htmlFor={`ms-amt-${ms.id}`}>
                                Amount (USDC)
                              </label>
                              <input
                                id={`ms-amt-${ms.id}`}
                                className="nv-field"
                                inputMode="decimal"
                                value={ms.amountUsdc}
                                onChange={(e) =>
                                  updateMilestone(ms.id, {
                                    amountUsdc: e.target.value,
                                  })
                                }
                              />
                            </div>
                            <div className="ws-field-group">
                              <label htmlFor={`ms-rev-${ms.id}`}>
                                Revision rounds (0–20)
                              </label>
                              <input
                                id={`ms-rev-${ms.id}`}
                                className="nv-field"
                                inputMode="numeric"
                                value={ms.revisionAllowance}
                                onChange={(e) =>
                                  updateMilestone(ms.id, {
                                    revisionAllowance: e.target.value,
                                  })
                                }
                              />
                            </div>
                          </div>
                          <div className="ws-row">
                            <span className="ws-fine">
                              Acceptance criteria ({ms.criteria.length}/16)
                            </span>
                            <button
                              className="nv-button"
                              data-kind="outline"
                              type="button"
                              disabled={ms.criteria.length >= 16}
                              onClick={() => addCriterion(ms.id)}
                            >
                              + Add criterion
                            </button>
                          </div>
                          {ms.criteria.map((c, cIdx) => (
                            <div className="ws-criterion-row" key={c.id}>
                              <div className="ws-fields-2">
                                <div className="ws-field-group">
                                  <label htmlFor={`crit-lbl-${c.id}`}>
                                    Criterion {cIdx + 1} label
                                  </label>
                                  <input
                                    id={`crit-lbl-${c.id}`}
                                    className="nv-field"
                                    maxLength={80}
                                    value={c.label}
                                    onChange={(e) =>
                                      updateCriterion(ms.id, c.id, {
                                        label: e.target.value,
                                      })
                                    }
                                  />
                                </div>
                                <div className="ws-field-group">
                                  <label htmlFor={`crit-ev-${c.id}`}>
                                    Required evidence
                                  </label>
                                  <input
                                    id={`crit-ev-${c.id}`}
                                    className="nv-field"
                                    maxLength={160}
                                    value={c.requiredEvidence}
                                    onChange={(e) =>
                                      updateCriterion(ms.id, c.id, {
                                        requiredEvidence: e.target.value,
                                      })
                                    }
                                  />
                                </div>
                              </div>
                              {ms.criteria.length > 1 && (
                                <div className="ws-actions">
                                  <button
                                    className="nv-button"
                                    data-kind="outline"
                                    type="button"
                                    onClick={() => removeCriterion(ms.id, c.id)}
                                  >
                                    Remove criterion
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </>
                )}

                <hr className="ws-rule" />

                {teams.length > 0 && (
                  <div className="ws-team-bar">
                    <div className="ws-field-group">
                      <label htmlFor="ws-saved-team">Reuse saved team</label>
                      <select
                        id="ws-saved-team"
                        className="nv-field"
                        value={selectedTeamId}
                        onChange={(e) => setSelectedTeamId(e.target.value)}
                      >
                        {teams.map((team) => (
                          <option key={team.id} value={team.id}>
                            {team.name} ({team.recipients.length})
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      className="nv-button"
                      data-kind="outline"
                      type="button"
                      onClick={() => {
                        const chosen = teams.find(
                          (t) => t.id === selectedTeamId,
                        );
                        if (chosen) applySavedTeam(chosen);
                      }}
                    >
                      Apply team
                    </button>
                  </div>
                )}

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
                <p className="ws-fine">
                  Destination 1 receives any 1-stroop rounding remainder.
                </p>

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

                <div className="ws-team-save">
                  <div className="ws-field-group">
                    <label htmlFor="ws-save-team-name">
                      Save current split as a team
                    </label>
                    <input
                      id="ws-save-team-name"
                      className="nv-field"
                      maxLength={80}
                      placeholder="Studio core (70/30)"
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                    />
                  </div>
                  <button
                    className="nv-button"
                    data-kind="outline"
                    type="button"
                    disabled={!!busyAction}
                    onClick={() => void handleSaveCurrentTeam()}
                  >
                    {busyAction === "save-team"
                      ? "Saving…"
                      : "Save split as team"}
                  </button>
                </div>

                {teamNotice && <p className="ws-fine">{teamNotice}</p>}

                <hr className="ws-rule" />

                {creationMode === "direct" ? (
                  <>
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
                              {formatBps(preview.bpsList[0] ?? 0)}
                            </div>
                            <div
                              style={{
                                width: `${(preview.bpsList[1] ?? 0) / 100}%`,
                              }}
                            >
                              {formatBps(preview.bpsList[1] ?? 0)}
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
                          Public checkout shows full destination addresses and
                          exact amounts, never private labels.
                        </p>
                      </div>
                    )}

                    <details className="ws-details">
                      <summary>Pay-to-unlock deliverable (optional)</summary>
                      <div className="ws-stack" style={{ marginTop: "12px" }}>
                        <p className="ws-fine">
                          Attach a final file URL kept on the server until
                          Stellar confirms this USDC payment.
                        </p>
                        <div className="ws-field-group">
                          <label htmlFor="ws-delivery-url">
                            Final deliverable URL (https://)
                          </label>
                          <input
                            id="ws-delivery-url"
                            className="nv-field"
                            type="url"
                            maxLength={2048}
                            placeholder="https://drive.example.com/final-kit.zip"
                            value={deliveryUrl}
                            onChange={(e) => setDeliveryUrl(e.target.value)}
                          />
                        </div>
                        <div className="ws-field-group">
                          <label htmlFor="ws-delivery-preview">
                            Public preview description
                          </label>
                          <input
                            id="ws-delivery-preview"
                            className="nv-field"
                            maxLength={280}
                            placeholder="Figma Brand Kit + 18 SVG exports"
                            value={deliveryPreview}
                            onChange={(e) => setDeliveryPreview(e.target.value)}
                          />
                        </div>
                        <div className="ws-field-group">
                          <label htmlFor="ws-delivery-note">
                            Unlock note (shown after payment)
                          </label>
                          <input
                            id="ws-delivery-note"
                            className="nv-field"
                            maxLength={280}
                            placeholder="Includes commercial license and source files."
                            value={deliveryNote}
                            onChange={(e) => setDeliveryNote(e.target.value)}
                          />
                        </div>
                      </div>
                    </details>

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
                  </>
                ) : (
                  <>
                    {protectedPreview.errors.length > 0 && (
                      <div className="ws-stack">
                        {protectedPreview.errors.map((err) => (
                          <p className="ws-error" key={err}>
                            {err}
                          </p>
                        ))}
                      </div>
                    )}

                    {protectedPreview.errors.length === 0 && (
                      <div className="ws-notice">
                        <span className="nv-label">
                          Protected agreement preview
                        </span>
                        <div className="ws-row">
                          <span>Total principal</span>
                          <strong>
                            {formatStroops(protectedPreview.principal)} USDC
                          </strong>
                        </div>
                        <div className="ws-row">
                          <span>Estimated escrow fee (0.3%)</span>
                          <strong>
                            {formatStroops(protectedPreview.totalEscrowFee)}{" "}
                            USDC
                          </strong>
                        </div>
                        <div className="ws-row">
                          <span>Novo fee</span>
                          <strong>0.00 USDC</strong>
                        </div>
                        <ul className="ws-preview-list">
                          {protectedPreview.parsedMilestones.map((ms) => (
                            <li key={ms.id}>
                              <div className="ws-row">
                                <strong>{ms.title}</strong>
                                <span>
                                  {formatStroops(ms.amount)} gross ·{" "}
                                  {formatStroops(ms.teamNet)} net
                                </span>
                              </div>
                            </li>
                          ))}
                        </ul>
                        <p className="ws-fine">
                          2-of-3 multisig resolver disclosure: Trustless Work V2
                          freezes roles and routes after funding; if 2 or more
                          resolver signers are unavailable, disputed funds
                          cannot be unilaterally withdrawn. Private team labels
                          are hidden from clients.
                        </p>
                      </div>
                    )}

                    <div className="ws-actions">
                      <button
                        className="nv-button"
                        type="button"
                        disabled={
                          !!busyAction ||
                          escrowState.status === "disabled" ||
                          protectedPreview.errors.length > 0
                        }
                        onClick={() => void handleCreateProtectedDraft()}
                      >
                        {busyAction === "create-protected"
                          ? "Creating draft…"
                          : "Create protected draft"}
                      </button>
                    </div>
                  </>
                )}
              </section>

              <div className="ws-stack-col">
                <section className="ws-panel" data-surface="white">
                  <div className="ws-row">
                    <h2 className="nv-title">Saved teams</h2>
                    <button
                      className="nv-button"
                      data-kind="outline"
                      type="button"
                      disabled={loadingTeams}
                      onClick={() => void fetchTeams(auth.wallet)}
                    >
                      {loadingTeams ? "Refreshing…" : "Refresh"}
                    </button>
                  </div>

                  {teams.length === 0 && !loadingTeams && (
                    <p className="nv-muted">
                      No saved teams yet. Save a split from the form to reuse it
                      across direct and protected quotes.
                    </p>
                  )}

                  {teams.length > 0 && (
                    <div className="ws-stack">
                      {teams.map((team) => (
                        <article className="ws-team-card" key={team.id}>
                          {editingTeamId === team.id ? (
                            <div className="ws-stack">
                              <div className="ws-field-group">
                                <label htmlFor={`edit-team-name-${team.id}`}>
                                  Team name
                                </label>
                                <input
                                  id={`edit-team-name-${team.id}`}
                                  className="nv-field"
                                  maxLength={80}
                                  value={editTeamName}
                                  onChange={(e) =>
                                    setEditTeamName(e.target.value)
                                  }
                                />
                              </div>
                              {editTeamRecipients.map((row, idx) => (
                                <div className="ws-recipient" key={row.id}>
                                  <div className="ws-row">
                                    <span className="nv-label">
                                      Destination {idx + 1}
                                    </span>
                                    {editTeamRecipients.length > 1 && (
                                      <button
                                        className="nv-button"
                                        data-kind="outline"
                                        type="button"
                                        onClick={() =>
                                          removeEditTeamRecipient(row.id)
                                        }
                                      >
                                        Remove
                                      </button>
                                    )}
                                  </div>
                                  <div className="ws-field-group">
                                    <label htmlFor={`edit-addr-${row.id}`}>
                                      Stellar address
                                    </label>
                                    <input
                                      id={`edit-addr-${row.id}`}
                                      className="nv-field ws-code"
                                      value={row.address}
                                      onChange={(e) =>
                                        updateEditTeamRecipient(row.id, {
                                          address: e.target.value,
                                        })
                                      }
                                    />
                                  </div>
                                  <div className="ws-recipient-meta">
                                    <div className="ws-field-group">
                                      <label htmlFor={`edit-lbl-${row.id}`}>
                                        Label
                                      </label>
                                      <input
                                        id={`edit-lbl-${row.id}`}
                                        className="nv-field"
                                        maxLength={60}
                                        value={row.label}
                                        onChange={(e) =>
                                          updateEditTeamRecipient(row.id, {
                                            label: e.target.value,
                                          })
                                        }
                                      />
                                    </div>
                                    <div className="ws-field-group">
                                      <label htmlFor={`edit-pct-${row.id}`}>
                                        Share (%)
                                      </label>
                                      <input
                                        id={`edit-pct-${row.id}`}
                                        className="nv-field"
                                        inputMode="decimal"
                                        value={row.percent}
                                        onChange={(e) =>
                                          updateEditTeamRecipient(row.id, {
                                            percent: e.target.value,
                                          })
                                        }
                                      />
                                    </div>
                                  </div>
                                </div>
                              ))}
                              <div className="ws-actions">
                                <button
                                  className="nv-button"
                                  data-kind="outline"
                                  type="button"
                                  disabled={editTeamRecipients.length >= 16}
                                  onClick={addEditTeamRecipient}
                                >
                                  + Add recipient
                                </button>
                                <button
                                  className="nv-button"
                                  type="button"
                                  disabled={!!busyAction}
                                  onClick={() => void handleUpdateTeam(team.id)}
                                >
                                  {busyAction === `edit-team-${team.id}`
                                    ? "Saving…"
                                    : "Save changes"}
                                </button>
                                <button
                                  className="nv-button"
                                  data-kind="outline"
                                  type="button"
                                  disabled={!!busyAction}
                                  onClick={() => setEditingTeamId(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="ws-row">
                                <strong>{team.name}</strong>
                                <span
                                  className="nv-status"
                                  data-state="neutral"
                                >
                                  {team.recipients.length} recipients
                                </span>
                              </div>
                              <ul className="ws-preview-list">
                                {team.recipients.map((r, idx) => (
                                  <li key={r.address}>
                                    <div className="ws-row">
                                      <span>
                                        {r.label || `Destination ${idx + 1}`}
                                      </span>
                                      <strong>{formatBps(r.bps)}</strong>
                                    </div>
                                    <code className="ws-code nv-muted">
                                      {r.address}
                                    </code>
                                  </li>
                                ))}
                              </ul>
                              <div className="ws-actions">
                                <button
                                  className="nv-button"
                                  type="button"
                                  onClick={() => applySavedTeam(team)}
                                >
                                  Use split
                                </button>
                                <button
                                  className="nv-button"
                                  data-kind="outline"
                                  type="button"
                                  disabled={!!busyAction}
                                  onClick={() => startEditTeam(team)}
                                >
                                  Edit
                                </button>
                                <button
                                  className="nv-button"
                                  data-kind="outline"
                                  type="button"
                                  disabled={!!busyAction}
                                  onClick={() => void handleArchiveTeam(team)}
                                >
                                  {busyAction === `archive-team-${team.id}`
                                    ? "Archiving…"
                                    : "Archive"}
                                </button>
                              </div>
                            </>
                          )}
                        </article>
                      ))}
                    </div>
                  )}

                  <p className="ws-fine">
                    Archived teams disappear from new selections; published
                    links and agreements stay unchanged.
                  </p>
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
                            {item.hasLockedDelivery && (
                              <span
                                className="nv-status"
                                data-state="neutral"
                                style={{ marginTop: "6px" }}
                              >
                                Locked delivery
                              </span>
                            )}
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
                              : item.state === "open" &&
                                  item.window === "expired"
                                ? "Expired"
                                : (item.state ?? "Unknown")}
                          </span>
                        </div>

                        {item.state === "paid" && item.paidPrice ? (
                          <div className="ws-row">
                            <span className="ws-fine">Paid</span>
                            <strong>
                              {formatStroops(item.paidPrice)} USDC
                            </strong>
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
                                {formatXlm(preparedCancel.networkFeeStroops)}{" "}
                                XLM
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

                <section className="ws-panel" data-surface="white">
                  <div className="ws-row">
                    <h2 className="nv-title">Protected agreements</h2>
                    <button
                      className="nv-button"
                      data-kind="outline"
                      type="button"
                      disabled={escrowState.loading}
                      onClick={() => void fetchEscrow(auth.wallet)}
                    >
                      {escrowState.loading ? "Refreshing…" : "Refresh"}
                    </button>
                  </div>

                  {escrowState.status === "disabled" && (
                    <p className="nv-muted">
                      Protected checkout is disabled on this deployment.
                    </p>
                  )}

                  {escrowState.status === "ready" &&
                    escrowState.agreements.length === 0 && (
                      <p className="nv-muted">
                        No protected agreements linked to this wallet yet.
                      </p>
                    )}

                  {escrowState.status === "ready" &&
                    escrowState.agreements.length > 0 && (
                      <div>
                        {escrowState.agreements.map((ag) => (
                          <article className="ws-link-card" key={ag.id}>
                            <div className="ws-row">
                              <div className="ws-stack">
                                <strong>{ag.title}</strong>
                                <span className="ws-fine">
                                  {ag.merchantName} · {ag.role}
                                </span>
                              </div>
                              <span
                                className="nv-status"
                                data-state={
                                  ag.status === "closed"
                                    ? "success"
                                    : ag.status === "active"
                                      ? "held"
                                      : ag.status === "needs_reconciliation"
                                        ? "error"
                                        : "neutral"
                                }
                              >
                                {ag.status.replace("_", " ")}
                              </span>
                            </div>
                            <div className="ws-row ws-fine">
                              <span>
                                Principal: {formatStroops(ag.principal)} USDC
                              </span>
                              <span>
                                Held: {formatStroops(ag.heldAmount)} USDC
                              </span>
                              <span>
                                Released: {formatStroops(ag.releasedAmount)}{" "}
                                USDC
                              </span>
                            </div>
                            <div className="ws-actions">
                              <Link
                                className="nv-button"
                                data-kind="outline"
                                href={`/escrow/${ag.id}`}
                              >
                                Open agreement
                              </Link>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}
                </section>
              </div>
            </div>
          </main>
        )}
      </div>
    </div>
  );
}
