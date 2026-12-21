"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import logoNight from "../../../design/novo-night.svg";
import { getExplorerTxUrl } from "../../../lib/network-config";
import {
  CONTRACT_ID_RE,
  STELLAR_ACCOUNT_RE,
  STELLAR_ADDR_RE,
  describeAgreementNextActor,
  describeMilestoneNextActor,
  formatBps,
  formatStroops,
  formatUnix,
  formatXlm,
  isSafeHttpsUrl,
  parseNonNegUsdcSafe,
  parseUsdcSafe,
  previewReleaseBreakdown,
} from "../../../lib/escrow-format";
import type {
  connect as connectWallet,
  login as loginWallet,
} from "../../../lib/wallet-login";
import "./escrow.css";

type WalletHandle = Awaited<ReturnType<typeof connectWallet>>;
type SessionHandle = Awaited<ReturnType<typeof loginWallet>>;

type AuthState =
  | { step: "connect"; message?: string }
  | { step: "busy"; message: string }
  | { step: "sign"; wallet: WalletHandle }
  | { step: "ready"; wallet: WalletHandle; session: SessionHandle };

type EscrowCriterion = {
  id: string;
  label: string;
  requiredEvidence: string;
};

type EscrowRecipient = {
  address: string;
  bps: number;
};

type EscrowEvidenceItem = {
  criterionId: string;
  reference: string;
};

type EscrowCredit = {
  address: string;
  amount: string;
};

type EscrowSubmissionView = {
  version: number;
  submittedBy: string;
  evidence: EscrowEvidenceItem[];
  submittedAt: string;
};

type EscrowFeedbackView = {
  targetVersion: number;
  requestedBy: string;
  unmetCriteria: string[];
  reason: string;
  requestedAt: string;
};

type EscrowMilestoneView = {
  index: number;
  title: string;
  amount: string;
  status:
    | "pending"
    | "ready"
    | "review"
    | "changes"
    | "overdue"
    | "approved"
    | "released"
    | "disputed"
    | "resolved";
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

type EscrowAgreementView = {
  id: string;
  network: string;
  role: "creator" | "client" | "collaborator" | "resolver";
  status:
    | "draft"
    | "accepted"
    | "awaiting_funding"
    | "active"
    | "needs_reconciliation"
    | "closed";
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

type EscrowActionName =
  | "fund"
  | "deliver"
  | "approve"
  | "release"
  | "dispute"
  | "resolve"
  | "withdraw_excess";

type PreparedEscrowAction = {
  action: EscrowActionName;
  targetContract: string;
  targetFunction: string;
  xdr: string;
  txHash: string;
  networkFeeStroops: string;
  novoFeeStroops: "0";
  releaseBreakdown?: {
    gross: string;
    escrowFee: string;
    teamNet: string;
    credits: EscrowCredit[];
  };
  resolutionBreakdown?: {
    milestoneGross: string;
    clientGross: string;
    clientFee: string;
    clientNet: string;
    teamGross: string;
    teamFee: string;
    teamNet: string;
    totalFee: string;
    teamCredits: EscrowCredit[];
  };
  multisigRequired?: true;
  disclosure?: string;
};

type PreparedState = {
  milestoneIndex?: number;
  action: EscrowActionName;
  prepared: PreparedEscrowAction;
  extra?: {
    amount?: string;
    reason?: string;
    clientGross?: string;
    teamGross?: string;
  };
};

type EscrowDeployStep =
  | "deploy_escrow"
  | "deploy_release"
  | "deploy_resolution"
  | "initialize_escrow";

type EscrowDeployProgress = {
  escrowContractId: string;
  releaseRouteId: string;
  resolutionRouteId: string;
  steps: Record<EscrowDeployStep, boolean>;
  defaultFeeAddress?: string;
};

type PreparedEscrowDeploy = {
  step: EscrowDeployStep;
  xdr: string;
  txHash: string;
  networkFeeStroops: string;
  novoFeeStroops: "0";
  escrowContractId: string;
  releaseRouteId: string;
  resolutionRouteId: string;
};

const DEPLOY_STEPS: { id: EscrowDeployStep; label: string }[] = [
  { id: "deploy_escrow", label: "1. Deploy escrow contract" },
  { id: "deploy_release", label: "2. Deploy release route" },
  { id: "deploy_resolution", label: "3. Deploy resolution route" },
  { id: "initialize_escrow", label: "4. Initialize escrow" },
];

type LoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "disabled"; message: string }
  | { status: "denied"; message: string }
  | {
      status: "ready";
      agreement: EscrowAgreementView;
      lockRiskDisclosure: string;
    };

function agreementBadgeState(
  status: EscrowAgreementView["status"],
): "success" | "pending" | "error" | "held" | "neutral" {
  switch (status) {
    case "closed":
      return "success";
    case "active":
      return "held";
    case "awaiting_funding":
      return "pending";
    case "needs_reconciliation":
      return "error";
    default:
      return "neutral";
  }
}

function milestoneBadgeState(
  status: EscrowMilestoneView["status"],
): "success" | "pending" | "error" | "held" | "neutral" {
  switch (status) {
    case "released":
    case "resolved":
      return "success";
    case "approved":
      return "held";
    case "review":
    case "changes":
      return "pending";
    case "overdue":
    case "disputed":
      return "error";
    default:
      return "neutral";
  }
}

function roleLabel(role: EscrowAgreementView["role"]): string {
  switch (role) {
    case "creator":
      return "Creator";
    case "client":
      return "Client";
    case "collaborator":
      return "Collaborator";
    case "resolver":
      return "Resolver (2-of-3)";
  }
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

export function EscrowClient({ agreementId }: { agreementId: string }) {
  const signer = process.env.NEXT_PUBLIC_NOVO_AUTH_SIGNER;
  const attempt = useRef<AbortController | null>(null);
  const pendingAuth = useRef(Promise.resolve());

  const [auth, setAuth] = useState<AuthState>({ step: "connect" });
  const [load, setLoad] = useState<LoadState>({ status: "idle" });
  const [notice, setNotice] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [preparedState, setPreparedState] = useState<PreparedState | null>(
    null,
  );

  // Agreement-level forms
  const [fundAmountUsdc, setFundAmountUsdc] = useState("");
  const [bindForm, setBindForm] = useState({
    escrowContractId: "",
    releaseRouteId: "",
    resolutionRouteId: "",
    adminAddress: "",
    feeAddress: "",
  });
  const [deployProgress, setDeployProgress] =
    useState<EscrowDeployProgress | null>(null);
  const [loadingDeploy, setLoadingDeploy] = useState(false);
  const [deployFeeAddress, setDeployFeeAddress] = useState("");
  const [preparedDeploy, setPreparedDeploy] =
    useState<PreparedEscrowDeploy | null>(null);

  // Per-milestone form states
  const [deliveryInputs, setDeliveryInputs] = useState<
    Record<number, Record<string, string>>
  >({});
  const [lockedDeliveryInputs, setLockedDeliveryInputs] = useState<
    Record<number, { url: string; preview: string; note: string }>
  >({});
  const [revisionCriteria, setRevisionCriteria] = useState<
    Record<number, string[]>
  >({});
  const [revisionReasons, setRevisionReasons] = useState<
    Record<number, string>
  >({});
  const [disputeReasons, setDisputeReasons] = useState<Record<number, string>>(
    {},
  );
  const [resolveInputs, setResolveInputs] = useState<
    Record<number, { clientUsdc: string; teamUsdc: string }>
  >({});
  const [signedResolveXdr, setSignedResolveXdr] = useState<
    Record<string, string>
  >({});

  const endSession = useCallback((message = "") => {
    const current = attempt.current;
    if (current) {
      current.abort();
      attempt.current = null;
    }
    setAuth({ step: "connect", ...(message ? { message } : {}) });
    setLoad({ status: "idle" });
    setPreparedState(null);
    setDeployProgress(null);
    setPreparedDeploy(null);
    setNotice("");
    setErrorMsg("");
    pendingAuth.current = pendingAuth.current.then(logoutServer);
  }, []);

  const authHeaders = useCallback(
    (wallet: WalletHandle, json = false): Record<string, string> => ({
      ...(json ? { "Content-Type": "application/json" } : {}),
      "X-Novo-Account": wallet.identity.account,
      "X-Novo-Network": wallet.identity.network,
    }),
    [],
  );

  const fetchDeployProgress = useCallback(
    async (wallet: WalletHandle) => {
      setLoadingDeploy(true);
      try {
        const response = await fetch(
          `/api/escrow/${encodeURIComponent(agreementId)}/deploy-status`,
          {
            cache: "no-store",
            redirect: "error",
            headers: authHeaders(wallet),
          },
        );
        if (response.status === 401) {
          endSession("Session expired. Sign in again.");
          return;
        }
        if (!response.ok) return;
        const data = (await response.json()) as EscrowDeployProgress;
        setDeployProgress(data);
        setDeployFeeAddress((prev) => prev || data.defaultFeeAddress || "");
      } finally {
        setLoadingDeploy(false);
      }
    },
    [agreementId, authHeaders, endSession],
  );

  const fetchAgreement = useCallback(
    async (wallet: WalletHandle) => {
      setLoad((prev) =>
        prev.status === "ready" ? prev : { status: "loading" },
      );
      try {
        const response = await fetch(
          `/api/escrow/${encodeURIComponent(agreementId)}`,
          {
            cache: "no-store",
            redirect: "error",
            headers: authHeaders(wallet),
          },
        );
        if (response.status === 401) {
          endSession("Session expired. Sign in again.");
          return;
        }
        const body = (await response.json().catch(() => ({}))) as {
          code?: string;
          error?: string;
          agreement?: EscrowAgreementView;
          lockRiskDisclosure?: string;
        };
        if (response.status === 503 && body.code === "PROTECTED_DISABLED") {
          setLoad({
            status: "disabled",
            message:
              body.error ??
              "Protected checkout is disabled for this deployment.",
          });
          return;
        }
        if (!response.ok || !body.agreement) {
          setLoad({
            status: "denied",
            message:
              "This wallet is not authorized to view this agreement, or the agreement does not exist.",
          });
          return;
        }
        const agreement = body.agreement;
        setLoad({
          status: "ready",
          agreement,
          lockRiskDisclosure: body.lockRiskDisclosure ?? "",
        });
        if (agreement.role === "creator" && agreement.status === "accepted") {
          void fetchDeployProgress(wallet);
        } else {
          setDeployProgress(null);
          setPreparedDeploy(null);
        }
        setFundAmountUsdc((prev) => {
          if (prev) return prev;
          return BigInt(agreement.shortfallAmount) > 0n
            ? formatStroops(agreement.shortfallAmount)
            : "";
        });
        setResolveInputs((prev) => {
          const next = { ...prev };
          for (const ms of agreement.milestones) {
            if (ms.status === "disputed" && !next[ms.index]) {
              next[ms.index] = {
                clientUsdc: formatStroops(ms.amount),
                teamUsdc: "0.00",
              };
            }
          }
          return next;
        });
      } catch {
        setLoad({
          status: "denied",
          message: "Could not load this agreement from the server.",
        });
      }
    },
    [agreementId, authHeaders, endSession, fetchDeployProgress],
  );

  function startConnect() {
    const controller = new AbortController();
    attempt.current = controller;
    setAuth({ step: "busy", message: "Waiting for wallet access…" });
    pendingAuth.current = pendingAuth.current.then(async () => {
      try {
        await logoutServer();
        const { connect } = await import("../../../lib/wallet-login");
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
        const { login } = await import("../../../lib/wallet-login");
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
          setAnnouncement("Signed in to protected agreement.");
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

  useEffect(() => {
    if (auth.step !== "ready") return;
    const { wallet, session } = auth;
    void fetchAgreement(wallet);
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
  }, [auth, fetchAgreement, endSession]);

  async function handleAcceptTerms(termsHash: string) {
    if (auth.step !== "ready") return;
    setBusyAction("accept");
    setErrorMsg("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/escrow/${encodeURIComponent(agreementId)}/accept`,
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: authHeaders(auth.wallet, true),
          body: JSON.stringify({ termsHash }),
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setErrorMsg(body.error ?? "Could not accept agreement terms.");
        return;
      }
      setNotice(
        "Terms accepted. Waiting for creator to bind Testnet contracts.",
      );
      setAnnouncement("Agreement terms accepted.");
      await fetchAgreement(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

  async function handlePrepareDeploy(step: EscrowDeployStep) {
    if (auth.step !== "ready") return;
    const feeAddr = deployFeeAddress.trim();
    if (!STELLAR_ACCOUNT_RE.test(feeAddr)) {
      setErrorMsg(
        "Enter a valid Trustless Work fee address (G…) before simulating deployment.",
      );
      return;
    }
    setBusyAction(`prepare-deploy-${step}`);
    setErrorMsg("");
    setNotice("");
    setPreparedDeploy(null);
    try {
      const response = await fetch(
        `/api/escrow/${encodeURIComponent(agreementId)}/prepare-deploy`,
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: authHeaders(auth.wallet, true),
          body: JSON.stringify({ step, feeAddress: feeAddr }),
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as
        PreparedEscrowDeploy | { error?: string };
      if (!response.ok || !("xdr" in body)) {
        setErrorMsg(
          "error" in body && body.error
            ? body.error
            : "Could not simulate deployment step.",
        );
        return;
      }
      setPreparedDeploy(body);
      setAnnouncement(
        `Deployment step simulated. Estimated network fee ${formatXlm(body.networkFeeStroops)} XLM.`,
      );
    } finally {
      setBusyAction("");
    }
  }

  async function handleSignDeploy(prepared: PreparedEscrowDeploy) {
    if (auth.step !== "ready") return;
    setErrorMsg("");
    let signedXdr: string;
    try {
      signedXdr = await auth.wallet.sign(prepared.xdr);
    } catch {
      setNotice("Signature cancelled. Deployment step was not submitted.");
      setAnnouncement("Signature cancelled.");
      return;
    }
    setBusyAction(`submit-deploy-${prepared.step}`);
    setNotice("");
    try {
      const response = await fetch(
        `/api/escrow/${encodeURIComponent(agreementId)}/submit-deploy`,
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: authHeaders(auth.wallet, true),
          body: JSON.stringify({ step: prepared.step, signedXdr }),
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        status?: string;
        txHash?: string;
        ledger?: number;
        error?: string;
      };
      if (response.status === 202 || body.status === "pending") {
        setPreparedDeploy(null);
        setNotice(
          `Deployment step pending confirmation (${body.txHash ?? "unknown"}). Refresh status shortly.`,
        );
        return;
      }
      if (!response.ok || body.status !== "confirmed") {
        setErrorMsg(body.error ?? "Deployment transaction failed on Testnet.");
        return;
      }
      setPreparedDeploy(null);
      setNotice(
        `Deployment step confirmed on ledger #${String(body.ledger ?? "")}.`,
      );
      setAnnouncement("Deployment step confirmed.");
      await fetchDeployProgress(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

  async function handleBindPayload(trimmed: {
    escrowContractId: string;
    releaseRouteId: string;
    resolutionRouteId: string;
    adminAddress: string;
    feeAddress: string;
  }) {
    if (auth.step !== "ready") return;
    setBusyAction("bind");
    setErrorMsg("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/escrow/${encodeURIComponent(agreementId)}/bind`,
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: authHeaders(auth.wallet, true),
          body: JSON.stringify(trimmed),
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setErrorMsg(body.error ?? "Contract verification failed.");
        return;
      }
      setNotice(
        "Pinned Testnet escrow contracts verified and bound. Ready for client funding.",
      );
      setAnnouncement("Contracts verified and bound.");
      await fetchAgreement(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

  async function handleBindContracts() {
    if (auth.step !== "ready") return;
    const trimmed = {
      escrowContractId: bindForm.escrowContractId.trim(),
      releaseRouteId: bindForm.releaseRouteId.trim(),
      resolutionRouteId: bindForm.resolutionRouteId.trim(),
      adminAddress: bindForm.adminAddress.trim(),
      feeAddress: bindForm.feeAddress.trim(),
    };
    if (
      !CONTRACT_ID_RE.test(trimmed.escrowContractId) ||
      !CONTRACT_ID_RE.test(trimmed.releaseRouteId) ||
      !CONTRACT_ID_RE.test(trimmed.resolutionRouteId)
    ) {
      setErrorMsg("Contract IDs must be valid Stellar contract IDs (C…).");
      return;
    }
    if (
      !STELLAR_ADDR_RE.test(trimmed.adminAddress) ||
      !STELLAR_ADDR_RE.test(trimmed.feeAddress)
    ) {
      setErrorMsg("Admin and fee addresses must be valid Stellar addresses.");
      return;
    }
    await handleBindPayload(trimmed);
  }

  async function handleDeliverEvidence(ms: EscrowMilestoneView) {
    if (auth.step !== "ready" || !ms.criteria) return;
    const fields = deliveryInputs[ms.index] ?? {};
    const evidence: EscrowEvidenceItem[] = [];
    for (const c of ms.criteria) {
      const ref = (fields[c.id] ?? "").trim();
      if (!ref) {
        setErrorMsg(`Enter delivery evidence for "${c.label}".`);
        return;
      }
      evidence.push({ criterionId: c.id, reference: ref });
    }
    const locked = lockedDeliveryInputs[ms.index];
    const lockedUrl = locked?.url.trim() ?? "";
    if (lockedUrl && !isSafeHttpsUrl(lockedUrl)) {
      setErrorMsg("Locked final deliverable URL must start with https://.");
      return;
    }
    setBusyAction(`deliver-${ms.index}`);
    setErrorMsg("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/escrow/${encodeURIComponent(agreementId)}/milestones/${ms.index}/deliver`,
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: authHeaders(auth.wallet, true),
          body: JSON.stringify({
            evidence,
            ...(lockedUrl
              ? {
                  lockedDeliveryUrl: lockedUrl,
                  ...(locked?.preview.trim()
                    ? { lockedDeliveryPreview: locked.preview.trim() }
                    : {}),
                  ...(locked?.note.trim()
                    ? { lockedDeliveryNote: locked.note.trim() }
                    : {}),
                }
              : {}),
          }),
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        version?: number;
        error?: string;
      };
      if (!response.ok) {
        setErrorMsg(body.error ?? "Could not submit delivery evidence.");
        return;
      }
      setDeliveryInputs((prev) => {
        const next = { ...prev };
        delete next[ms.index];
        return next;
      });
      setLockedDeliveryInputs((prev) => {
        const next = { ...prev };
        delete next[ms.index];
        return next;
      });
      setNotice(
        `Milestone ${ms.index + 1} delivery v${body.version ?? ms.currentVersion + 1} submitted for review.`,
      );
      setAnnouncement(`Milestone ${ms.index + 1} delivery submitted.`);
      await fetchAgreement(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

  async function handleRequestRevision(ms: EscrowMilestoneView) {
    if (auth.step !== "ready") return;
    const unmet = revisionCriteria[ms.index] ?? [];
    const reason = (revisionReasons[ms.index] ?? "").trim();
    if (unmet.length === 0) {
      setErrorMsg("Select at least one unmet criterion for revision.");
      return;
    }
    if (!reason) {
      setErrorMsg("Explain what needs to be changed for the revision request.");
      return;
    }
    setBusyAction(`revision-${ms.index}`);
    setErrorMsg("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/escrow/${encodeURIComponent(agreementId)}/milestones/${ms.index}/revision`,
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: authHeaders(auth.wallet, true),
          body: JSON.stringify({
            targetVersion: ms.currentVersion,
            unmetCriteria: unmet,
            reason,
          }),
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setErrorMsg(body.error ?? "Could not request revision.");
        return;
      }
      setRevisionCriteria((prev) => {
        const next = { ...prev };
        delete next[ms.index];
        return next;
      });
      setRevisionReasons((prev) => {
        const next = { ...prev };
        delete next[ms.index];
        return next;
      });
      setNotice(`Revision requested for milestone ${ms.index + 1}.`);
      setAnnouncement(`Revision requested for milestone ${ms.index + 1}.`);
      await fetchAgreement(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

  async function handlePurgeEvidence(msIndex: number) {
    if (auth.step !== "ready") return;
    setBusyAction(`purge-${msIndex}`);
    setErrorMsg("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/escrow/${encodeURIComponent(agreementId)}/milestones/${msIndex}/purge`,
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: authHeaders(auth.wallet, true),
          body: "{}",
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setErrorMsg(body.error ?? "Could not purge milestone evidence.");
        return;
      }
      setNotice(`Dispute evidence purged for milestone ${msIndex + 1}.`);
      setAnnouncement(`Milestone ${msIndex + 1} evidence purged.`);
      await fetchAgreement(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

  async function handlePrepareAction(
    payload: Record<string, unknown>,
    key: string,
    action: EscrowActionName,
    milestoneIndex?: number,
    extra?: PreparedState["extra"],
  ) {
    if (auth.step !== "ready") return;
    setBusyAction(key);
    setErrorMsg("");
    setNotice("");
    setPreparedState(null);
    try {
      const response = await fetch(
        `/api/escrow/${encodeURIComponent(agreementId)}/prepare-action`,
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: authHeaders(auth.wallet, true),
          body: JSON.stringify(payload),
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as
        PreparedEscrowAction | { error?: string };
      if (!response.ok || !("xdr" in body)) {
        const msg =
          "error" in body && body.error
            ? body.error
            : "Simulation failed on Stellar Testnet.";
        setErrorMsg(msg);
        return;
      }
      const next: PreparedState = {
        action,
        prepared: body,
        ...(milestoneIndex !== undefined ? { milestoneIndex } : {}),
        ...(extra ? { extra } : {}),
      };
      setPreparedState(next);
      setAnnouncement(
        `Action simulated. Estimated network fee ${formatXlm(body.networkFeeStroops)} XLM.`,
      );
    } finally {
      setBusyAction("");
    }
  }

  async function submitEnvelope(
    state: PreparedState,
    signedXdr: string,
    busyKey: string,
  ) {
    if (auth.step !== "ready") return;
    setBusyAction(busyKey);
    setErrorMsg("");
    setNotice("");
    try {
      const payload: Record<string, unknown> = {
        action: state.action,
        signedXdr: signedXdr.trim(),
        ...(state.milestoneIndex !== undefined
          ? { milestoneIndex: state.milestoneIndex }
          : {}),
        ...(state.extra?.amount !== undefined
          ? { amount: state.extra.amount }
          : {}),
        ...(state.extra?.reason !== undefined
          ? { reason: state.extra.reason }
          : {}),
        ...(state.extra?.clientGross !== undefined
          ? { clientGross: state.extra.clientGross }
          : {}),
        ...(state.extra?.teamGross !== undefined
          ? { teamGross: state.extra.teamGross }
          : {}),
      };
      const response = await fetch(
        `/api/escrow/${encodeURIComponent(agreementId)}/submit-action`,
        {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: authHeaders(auth.wallet, true),
          body: JSON.stringify(payload),
        },
      );
      if (response.status === 401) {
        endSession("Session expired. Sign in again.");
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        status?: string;
        txHash?: string;
        ledger?: string | number;
        error?: string;
      };
      if (response.status === 202 || body.status === "pending") {
        setPreparedState(null);
        setNotice(
          `Transaction submitted and pending confirmation (${body.txHash ?? "unknown"}).`,
        );
        return;
      }
      if (!response.ok || body.status !== "confirmed") {
        setErrorMsg(body.error ?? "Transaction failed on Stellar Testnet.");
        return;
      }
      setPreparedState(null);
      if (state.action === "resolve" || state.action === "withdraw_excess") {
        const msKey =
          state.milestoneIndex !== undefined
            ? String(state.milestoneIndex)
            : "excess";
        setSignedResolveXdr((prev) => {
          const next = { ...prev };
          delete next[msKey];
          return next;
        });
      }
      setNotice(
        `Action "${state.action}" confirmed on ledger #${String(body.ledger ?? "")}.`,
      );
      setAnnouncement(`Action ${state.action} confirmed on Testnet.`);
      await fetchAgreement(auth.wallet);
    } finally {
      setBusyAction("");
    }
  }

  async function handleSignAndSubmit(state: PreparedState, busyKey: string) {
    if (auth.step !== "ready") return;
    setErrorMsg("");
    let signedXdr: string;
    try {
      signedXdr = await auth.wallet.sign(state.prepared.xdr);
    } catch {
      setNotice("Signature cancelled. No transaction was submitted.");
      setAnnouncement("Signature cancelled.");
      return;
    }
    await submitEnvelope(state, signedXdr, busyKey);
  }

  function renderSimulationPreview(state: PreparedState) {
    const { prepared } = state;
    const isMultisig = Boolean(prepared.multisigRequired);
    const msKey =
      state.milestoneIndex !== undefined
        ? String(state.milestoneIndex)
        : "excess";
    const key = `submit-${state.action}-${state.milestoneIndex ?? "ag"}`;
    const pasted = isMultisig ? (signedResolveXdr[msKey] ?? "") : "";
    return (
      <div className="es-notice">
        <span className="nv-label">
          Simulation preview · {prepared.targetFunction}
        </span>
        {state.action === "approve" && (
          <p>
            <strong>
              Approval only — 0.00 USDC moves until Release funds is executed.
            </strong>
          </p>
        )}
        {state.action === "fund" && state.extra?.amount && (
          <div className="es-row es-tabular">
            <span>Funding amount</span>
            <strong>{formatStroops(state.extra.amount)} USDC</strong>
          </div>
        )}
        {prepared.disclosure && (
          <p className="es-fine">{prepared.disclosure}</p>
        )}
        {prepared.releaseBreakdown && (
          <div className="es-stack">
            <div className="es-row es-tabular">
              <span>Milestone gross</span>
              <strong>
                {formatStroops(prepared.releaseBreakdown.gross)} USDC
              </strong>
            </div>
            <div className="es-row es-tabular">
              <span>Escrow fee (0.3%)</span>
              <strong>
                {formatStroops(prepared.releaseBreakdown.escrowFee)} USDC
              </strong>
            </div>
            <ul className="es-list">
              {prepared.releaseBreakdown.credits.map((c) => (
                <li key={c.address}>
                  <div className="es-row">
                    <code className="es-code nv-muted">{c.address}</code>
                    <strong>{formatStroops(c.amount)} USDC</strong>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        {prepared.resolutionBreakdown && (
          <div className="es-stack">
            <div className="es-row es-tabular">
              <span>Client gross / fee / net</span>
              <strong>
                {formatStroops(prepared.resolutionBreakdown.clientGross)} /{" "}
                {formatStroops(prepared.resolutionBreakdown.clientFee)} /{" "}
                {formatStroops(prepared.resolutionBreakdown.clientNet)} USDC
              </strong>
            </div>
            <div className="es-row es-tabular">
              <span>Team gross / fee / net</span>
              <strong>
                {formatStroops(prepared.resolutionBreakdown.teamGross)} /{" "}
                {formatStroops(prepared.resolutionBreakdown.teamFee)} /{" "}
                {formatStroops(prepared.resolutionBreakdown.teamNet)} USDC
              </strong>
            </div>
            <div className="es-row es-tabular">
              <span>Total escrow fee (0.3%)</span>
              <strong>
                {formatStroops(prepared.resolutionBreakdown.totalFee)} USDC
              </strong>
            </div>
            {prepared.resolutionBreakdown.teamCredits.length > 0 && (
              <ul className="es-list">
                {prepared.resolutionBreakdown.teamCredits.map((c) => (
                  <li key={c.address}>
                    <div className="es-row">
                      <code className="es-code nv-muted">{c.address}</code>
                      <strong>{formatStroops(c.amount)} USDC</strong>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="es-row es-tabular">
          <span>Estimated network fee</span>
          <strong>{formatXlm(prepared.networkFeeStroops)} XLM</strong>
        </div>
        <div className="es-row es-tabular">
          <span>Novo fee</span>
          <strong>0.00 USDC</strong>
        </div>

        {isMultisig && (
          <div className="es-stack">
            <p className="es-fine">
              2-of-3 multisig required: share the unsigned XDR below with a
              co-signer, collect 2 valid signatures, and submit the combined
              signed envelope.
            </p>
            <div className="es-field-group">
              <label htmlFor={`prepared-xdr-${msKey}`}>
                Unsigned prepared XDR
              </label>
              <textarea
                id={`prepared-xdr-${msKey}`}
                className="nv-field es-textarea es-code"
                readOnly
                value={prepared.xdr}
              />
            </div>
            <div className="es-actions">
              <button
                className="nv-button"
                data-kind="outline"
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(prepared.xdr);
                  setAnnouncement("Prepared XDR copied.");
                }}
              >
                Copy prepared XDR
              </button>
            </div>
            <div className="es-field-group">
              <label htmlFor={`signed-xdr-${msKey}`}>
                Paste 2-of-3 signed XDR
              </label>
              <textarea
                id={`signed-xdr-${msKey}`}
                className="nv-field es-textarea es-code"
                placeholder="AAAA…"
                value={pasted}
                onChange={(e) => {
                  const val = e.target.value;
                  setSignedResolveXdr((prev) => ({ ...prev, [msKey]: val }));
                }}
              />
            </div>
            <div className="es-actions">
              <button
                className="nv-button"
                type="button"
                disabled={!!busyAction || !pasted.trim()}
                onClick={() =>
                  void submitEnvelope(state, pasted, `${key}-pasted`)
                }
              >
                {busyAction === `${key}-pasted`
                  ? "Submitting…"
                  : state.action === "withdraw_excess"
                    ? "Submit signed withdrawal"
                    : "Submit signed resolution"}
              </button>
            </div>
          </div>
        )}

        <div className="es-actions">
          <button
            className="nv-button"
            data-kind={isMultisig ? "outline" : undefined}
            type="button"
            disabled={!!busyAction}
            onClick={() => void handleSignAndSubmit(state, key)}
          >
            {busyAction === key
              ? "Submitting…"
              : isMultisig
                ? "Sign with connected wallet"
                : state.action === "fund"
                  ? "Sign & fund escrow"
                  : state.action === "approve"
                    ? "Sign & approve delivery"
                    : state.action === "release"
                      ? "Sign & release funds"
                      : state.action === "dispute"
                        ? "Sign & open dispute"
                        : state.action === "withdraw_excess"
                          ? "Sign & withdraw excess"
                          : "Sign & submit"}
          </button>
          <button
            className="nv-button"
            data-kind="outline"
            type="button"
            disabled={!!busyAction}
            onClick={() => setPreparedState(null)}
          >
            Discard simulation
          </button>
        </div>
      </div>
    );
  }

  const agreement = load.status === "ready" ? load.agreement : null;
  const lockRiskDisclosure =
    load.status === "ready" ? load.lockRiskDisclosure : "";

  return (
    <div className="es-page" data-surface="night">
      <div className="es-shell">
        <header className="es-header">
          <Link className="es-brand" href="/" aria-label="Novo home">
            <Image
              src={logoNight}
              alt="Novo"
              width={114}
              height={34}
              unoptimized
            />
          </Link>
          <div className="es-header-right">
            <span className="nv-label">Protected / Testnet</span>
            <Link className="nv-button" data-kind="outline" href="/workspace">
              Workspace
            </Link>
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

        <div className="es-sr-only" aria-live="polite" role="status">
          {announcement}
        </div>

        {auth.step !== "ready" && (
          <main className="es-panel">
            <h1 className="nv-title">Protected agreement</h1>
            {auth.step === "connect" && (
              <>
                {auth.message && <p className="es-error">{auth.message}</p>}
                <p className="nv-muted">
                  Sign in with the invited Stellar Testnet wallet to view this
                  private agreement. No agreement details are exposed before
                  wallet verification.
                </p>
                {signer ? (
                  <div className="es-actions">
                    <button
                      className="nv-button"
                      type="button"
                      onClick={startConnect}
                    >
                      Connect Varial (Freighter)
                    </button>
                  </div>
                ) : (
                  <p className="es-error">
                    Testnet sign-in is not configured on this server.
                  </p>
                )}
              </>
            )}
            {auth.step === "busy" && <p>{auth.message}</p>}
            {auth.step === "sign" && (
              <>
                <code className="es-code">{auth.wallet.identity.account}</code>
                <p className="nv-muted">
                  Sign the one-time SEP-10 challenge for {location.hostname}. No
                  payment or network fee is charged.
                </p>
                <div className="es-actions">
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

        {auth.step === "ready" && load.status === "loading" && (
          <main className="es-panel">
            <h1 className="nv-title">Loading protected agreement…</h1>
            <p className="nv-muted">
              Verifying wallet access and reading current milestone state.
            </p>
          </main>
        )}

        {auth.step === "ready" && load.status === "disabled" && (
          <main className="es-panel">
            <h1 className="nv-title">Protected checkout disabled</h1>
            <p className="nv-muted">{load.message}</p>
            <div className="es-actions">
              <Link className="nv-button" href="/workspace">
                Return to workspace
              </Link>
            </div>
          </main>
        )}

        {auth.step === "ready" && load.status === "denied" && (
          <main className="es-panel">
            <h1 className="nv-title">Access unavailable</h1>
            <p className="nv-muted">{load.message}</p>
            <div className="es-actions">
              <Link className="nv-button" href="/workspace">
                Return to workspace
              </Link>
            </div>
          </main>
        )}

        {auth.step === "ready" && agreement && (
          <main className="es-main">
            <section className="es-panel">
              <div className="es-row">
                <div className="es-stack">
                  <span className="nv-label">{agreement.merchantName}</span>
                  <h1 className="nv-title">{agreement.title}</h1>
                </div>
                <div className="es-badges">
                  <span className="nv-status" data-state="neutral">
                    {roleLabel(agreement.role)}
                  </span>
                  <span
                    className="nv-status"
                    data-state={agreementBadgeState(agreement.status)}
                  >
                    {agreement.status.replace("_", " ")}
                  </span>
                  <button
                    className="nv-button"
                    data-kind="outline"
                    type="button"
                    disabled={!!busyAction}
                    onClick={() => void fetchAgreement(auth.wallet)}
                  >
                    Refresh
                  </button>
                </div>
              </div>

              <p className="nv-muted">
                {describeAgreementNextActor(
                  agreement.status,
                  BigInt(agreement.shortfallAmount) > 0n,
                  BigInt(agreement.excessAmount) > 0n,
                )}
              </p>

              {notice && (
                <div className="es-notice" data-tone="positive">
                  <strong>{notice}</strong>
                </div>
              )}

              {errorMsg && (
                <div className="es-notice" data-tone="danger">
                  <strong>{errorMsg}</strong>
                </div>
              )}

              <div className="es-metrics">
                <div className="es-metric">
                  <span className="nv-label">Held in escrow</span>
                  <strong className="nv-money">
                    {formatStroops(agreement.heldAmount)}
                  </strong>
                  <span className="es-fine">USDC locked · not available</span>
                </div>
                <div className="es-metric">
                  <span className="nv-label">Released</span>
                  <strong className="nv-money">
                    {formatStroops(agreement.releasedAmount)}
                  </strong>
                  <span className="es-fine">USDC paid to team</span>
                </div>
                <div className="es-metric">
                  <span className="nv-label">Returned</span>
                  <strong className="nv-money">
                    {formatStroops(agreement.returnedAmount)}
                  </strong>
                  <span className="es-fine">USDC refunded to client</span>
                </div>
                <div className="es-metric">
                  <span className="nv-label">Escrow fees (0.3%)</span>
                  <strong className="nv-money">
                    {formatStroops(agreement.escrowFeesAmount)}
                  </strong>
                  <span className="es-fine">Trustless Work V2</span>
                </div>
                <div className="es-metric">
                  <span className="nv-label">Novo fees</span>
                  <strong className="nv-money">0.00</strong>
                  <span className="es-fine">USDC Testnet pilot</span>
                </div>
              </div>

              {(agreement.status === "needs_reconciliation" ||
                BigInt(agreement.excessAmount) > 0n) && (
                <div className="es-notice" data-tone="warning">
                  <strong>
                    Needs reconciliation · Excess funded:{" "}
                    {formatStroops(agreement.excessAmount)} USDC
                  </strong>
                  <p>
                    Funded balance exceeds agreement principal. Once all
                    milestones are terminal, the 2-of-3 multisig resolver can
                    withdraw the excess balance.
                  </p>
                </div>
              )}

              {(agreement.status === "draft" ||
                agreement.status === "accepted" ||
                agreement.status === "awaiting_funding" ||
                agreement.role === "resolver") &&
                lockRiskDisclosure && (
                  <div className="es-notice" data-tone="warning">
                    <span className="nv-label">
                      Pre-funding disclosure · 2-of-3 resolver
                    </span>
                    <p>{lockRiskDisclosure}</p>
                  </div>
                )}

              <details className="es-details">
                <summary>
                  <span>Agreement terms &amp; verified contracts</span>
                  <span className="nv-label">
                    {formatStroops(agreement.principal)} USDC
                  </span>
                </summary>
                <div className="es-details-body">
                  <dl className="es-kv">
                    <div>
                      <dt>Principal</dt>
                      <dd>{formatStroops(agreement.principal)} USDC</dd>
                    </div>
                    <div>
                      <dt>Funded</dt>
                      <dd>{formatStroops(agreement.fundedAmount)} USDC</dd>
                    </div>
                    <div>
                      <dt>Terms hash</dt>
                      <dd className="es-code">{agreement.termsHash}</dd>
                    </div>
                    <div>
                      <dt>Network</dt>
                      <dd>{agreement.network}</dd>
                    </div>
                    {agreement.creatorAddress && (
                      <div>
                        <dt>Creator</dt>
                        <dd className="es-code">{agreement.creatorAddress}</dd>
                      </div>
                    )}
                    {agreement.clientAddress && (
                      <div>
                        <dt>Client</dt>
                        <dd className="es-code">{agreement.clientAddress}</dd>
                      </div>
                    )}
                    {agreement.resolverAddress && (
                      <div>
                        <dt>2-of-3 multisig resolver</dt>
                        <dd className="es-code">{agreement.resolverAddress}</dd>
                      </div>
                    )}
                    {agreement.escrowContractId && (
                      <div>
                        <dt>Escrow contract</dt>
                        <dd className="es-code">
                          {agreement.escrowContractId}
                        </dd>
                      </div>
                    )}
                    {agreement.releaseRouteId && (
                      <div>
                        <dt>Release route</dt>
                        <dd className="es-code">{agreement.releaseRouteId}</dd>
                      </div>
                    )}
                    {agreement.resolutionRouteId && (
                      <div>
                        <dt>Resolution route</dt>
                        <dd className="es-code">
                          {agreement.resolutionRouteId}
                        </dd>
                      </div>
                    )}
                  </dl>
                </div>
              </details>

              {agreement.role === "client" && agreement.status === "draft" && (
                <div className="es-action-box">
                  <span className="nv-label">Client action</span>
                  <p>
                    Review the milestones, acceptance criteria, revision limits,
                    and 2-of-3 resolver lock-risk disclosure before accepting.
                  </p>
                  <div className="es-actions">
                    <button
                      className="nv-button"
                      type="button"
                      disabled={!!busyAction}
                      onClick={() =>
                        void handleAcceptTerms(agreement.termsHash)
                      }
                    >
                      {busyAction === "accept"
                        ? "Accepting…"
                        : "Accept agreement terms"}
                    </button>
                  </div>
                </div>
              )}

              {agreement.role === "creator" &&
                agreement.status === "accepted" && (
                  <div className="es-stack-lg">
                    <div className="es-action-box">
                      <div className="es-row">
                        <span className="nv-label">
                          Guided Testnet deployment (no CLI required)
                        </span>
                        <button
                          className="nv-button"
                          data-kind="outline"
                          type="button"
                          disabled={loadingDeploy || !!busyAction}
                          onClick={() => void fetchDeployProgress(auth.wallet)}
                        >
                          {loadingDeploy ? "Checking…" : "Refresh status"}
                        </button>
                      </div>
                      <p className="es-fine">
                        Deploy and initialize the pinned Trustless Work V2
                        escrow and route contracts directly with your wallet,
                        then verify and bind them to this agreement.
                      </p>

                      {deployProgress && (
                        <>
                          <dl className="es-kv">
                            <div>
                              <dt>Derived escrow contract</dt>
                              <dd className="es-code">
                                {deployProgress.escrowContractId}
                              </dd>
                            </div>
                            <div>
                              <dt>Derived release route</dt>
                              <dd className="es-code">
                                {deployProgress.releaseRouteId}
                              </dd>
                            </div>
                            <div>
                              <dt>Derived resolution route</dt>
                              <dd className="es-code">
                                {deployProgress.resolutionRouteId}
                              </dd>
                            </div>
                          </dl>

                          <div className="es-field-group">
                            <label htmlFor="deploy-fee-addr">
                              Trustless Work fee address
                            </label>
                            <input
                              id="deploy-fee-addr"
                              className="nv-field es-code"
                              placeholder="G…"
                              value={deployFeeAddress}
                              onChange={(e) => {
                                setDeployFeeAddress(e.target.value);
                                setPreparedDeploy(null);
                              }}
                            />
                            <span className="es-fine">
                              Must hold a Circle Testnet USDC trustline and be
                              distinct from creator, client, resolver, and
                              payout recipients.
                            </span>
                          </div>

                          {(() => {
                            const nextIdx = DEPLOY_STEPS.findIndex(
                              (s) => !deployProgress.steps[s.id],
                            );
                            const allDeployed = nextIdx === -1;
                            const nextStep = allDeployed
                              ? null
                              : DEPLOY_STEPS[nextIdx];
                            return (
                              <>
                                <ol className="es-deploy-steps">
                                  {DEPLOY_STEPS.map((s, idx) => {
                                    const done = deployProgress.steps[s.id];
                                    const isNext = !done && idx === nextIdx;
                                    return (
                                      <li key={s.id}>
                                        <span>{s.label}</span>
                                        <span
                                          className="nv-status"
                                          data-state={
                                            done
                                              ? "success"
                                              : isNext
                                                ? "pending"
                                                : "neutral"
                                          }
                                        >
                                          {done
                                            ? "Done"
                                            : isNext
                                              ? "Next"
                                              : "Waiting"}
                                        </span>
                                      </li>
                                    );
                                  })}
                                  <li>
                                    <span>5. Verify &amp; bind agreement</span>
                                    <span
                                      className="nv-status"
                                      data-state={
                                        allDeployed ? "pending" : "neutral"
                                      }
                                    >
                                      {allDeployed ? "Next" : "Waiting"}
                                    </span>
                                  </li>
                                </ol>

                                {nextStep ? (
                                  <div className="es-actions">
                                    <button
                                      className="nv-button"
                                      type="button"
                                      disabled={!!busyAction}
                                      onClick={() =>
                                        void handlePrepareDeploy(nextStep.id)
                                      }
                                    >
                                      {busyAction ===
                                      `prepare-deploy-${nextStep.id}`
                                        ? "Simulating…"
                                        : `Simulate step ${nextIdx + 1} of 4`}
                                    </button>
                                  </div>
                                ) : (
                                  <div className="es-actions">
                                    <button
                                      className="nv-button"
                                      type="button"
                                      disabled={!!busyAction}
                                      onClick={() => {
                                        const feeAddr = deployFeeAddress.trim();
                                        if (!STELLAR_ACCOUNT_RE.test(feeAddr)) {
                                          setErrorMsg(
                                            "Enter the Trustless Work fee address (G…) used during deployment.",
                                          );
                                          return;
                                        }
                                        void handleBindPayload({
                                          escrowContractId:
                                            deployProgress.escrowContractId,
                                          releaseRouteId:
                                            deployProgress.releaseRouteId,
                                          resolutionRouteId:
                                            deployProgress.resolutionRouteId,
                                          adminAddress:
                                            auth.wallet.identity.account,
                                          feeAddress: feeAddr,
                                        });
                                      }}
                                    >
                                      {busyAction === "bind"
                                        ? "Verifying…"
                                        : "Verify & bind deployed contracts"}
                                    </button>
                                  </div>
                                )}

                                {preparedDeploy && nextStep && (
                                  <div className="es-notice">
                                    <span className="nv-label">
                                      Simulation preview · {nextStep.label}
                                    </span>
                                    <div className="es-row es-tabular">
                                      <span>Target contract</span>
                                      <code className="es-code">
                                        {preparedDeploy.step ===
                                        "deploy_release"
                                          ? preparedDeploy.releaseRouteId
                                          : preparedDeploy.step ===
                                              "deploy_resolution"
                                            ? preparedDeploy.resolutionRouteId
                                            : preparedDeploy.escrowContractId}
                                      </code>
                                    </div>
                                    <div className="es-row es-tabular">
                                      <span>Estimated network fee</span>
                                      <strong>
                                        {formatXlm(
                                          preparedDeploy.networkFeeStroops,
                                        )}{" "}
                                        XLM
                                      </strong>
                                    </div>
                                    <div className="es-row es-tabular">
                                      <span>Novo fee</span>
                                      <strong>0.00 USDC</strong>
                                    </div>
                                    <div className="es-actions">
                                      <button
                                        className="nv-button"
                                        type="button"
                                        disabled={!!busyAction}
                                        onClick={() =>
                                          void handleSignDeploy(preparedDeploy)
                                        }
                                      >
                                        {busyAction ===
                                        `submit-deploy-${preparedDeploy.step}`
                                          ? "Submitting…"
                                          : `Sign & submit step ${nextIdx + 1} of 4`}
                                      </button>
                                      <button
                                        className="nv-button"
                                        data-kind="outline"
                                        type="button"
                                        disabled={!!busyAction}
                                        onClick={() => setPreparedDeploy(null)}
                                      >
                                        Discard simulation
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </>
                      )}
                    </div>

                    <details className="es-details">
                      <summary>
                        <span>Manual contract binding (advanced / CLI)</span>
                        <span className="nv-label">Override</span>
                      </summary>
                      <div className="es-details-body">
                        <p className="es-fine">
                          The server verifies pinned Trustless Work V2 and route
                          WASM hashes, milestone totals, and roles before moving
                          to funding.
                        </p>
                        <div className="es-fields-2">
                          <div className="es-field-group">
                            <label htmlFor="bind-escrow">
                              Escrow contract ID
                            </label>
                            <input
                              id="bind-escrow"
                              className="nv-field es-code"
                              placeholder="C…"
                              value={bindForm.escrowContractId}
                              onChange={(e) =>
                                setBindForm((p) => ({
                                  ...p,
                                  escrowContractId: e.target.value,
                                }))
                              }
                            />
                          </div>
                          <div className="es-field-group">
                            <label htmlFor="bind-release">
                              Release route ID
                            </label>
                            <input
                              id="bind-release"
                              className="nv-field es-code"
                              placeholder="C…"
                              value={bindForm.releaseRouteId}
                              onChange={(e) =>
                                setBindForm((p) => ({
                                  ...p,
                                  releaseRouteId: e.target.value,
                                }))
                              }
                            />
                          </div>
                          <div className="es-field-group">
                            <label htmlFor="bind-resolution">
                              Resolution route ID
                            </label>
                            <input
                              id="bind-resolution"
                              className="nv-field es-code"
                              placeholder="C…"
                              value={bindForm.resolutionRouteId}
                              onChange={(e) =>
                                setBindForm((p) => ({
                                  ...p,
                                  resolutionRouteId: e.target.value,
                                }))
                              }
                            />
                          </div>
                          <div className="es-field-group">
                            <label htmlFor="bind-admin">Admin address</label>
                            <input
                              id="bind-admin"
                              className="nv-field es-code"
                              placeholder="G… or C…"
                              value={bindForm.adminAddress}
                              onChange={(e) =>
                                setBindForm((p) => ({
                                  ...p,
                                  adminAddress: e.target.value,
                                }))
                              }
                            />
                          </div>
                        </div>
                        <div className="es-field-group">
                          <label htmlFor="bind-fee">Fee sink address</label>
                          <input
                            id="bind-fee"
                            className="nv-field es-code"
                            placeholder="G… or C…"
                            value={bindForm.feeAddress}
                            onChange={(e) =>
                              setBindForm((p) => ({
                                ...p,
                                feeAddress: e.target.value,
                              }))
                            }
                          />
                        </div>
                        <div className="es-actions">
                          <button
                            className="nv-button"
                            type="button"
                            disabled={!!busyAction}
                            onClick={() => void handleBindContracts()}
                          >
                            {busyAction === "bind"
                              ? "Verifying…"
                              : "Verify & bind contracts"}
                          </button>
                        </div>
                      </div>
                    </details>
                  </div>
                )}

              {agreement.role === "client" &&
                agreement.escrowContractId &&
                (agreement.status === "awaiting_funding" ||
                  BigInt(agreement.shortfallAmount) > 0n) && (
                  <div className="es-action-box">
                    <span className="nv-label">
                      Fund escrow (partial allowed)
                    </span>
                    <div className="es-field-group">
                      <label htmlFor="fund-amount">
                        Funding amount (USDC · remaining shortfall{" "}
                        {formatStroops(agreement.shortfallAmount)} USDC)
                      </label>
                      <input
                        id="fund-amount"
                        className="nv-field"
                        inputMode="decimal"
                        value={fundAmountUsdc}
                        onChange={(e) => {
                          setFundAmountUsdc(e.target.value);
                          setPreparedState(null);
                        }}
                      />
                    </div>
                    <div className="es-actions">
                      <button
                        className="nv-button"
                        type="button"
                        disabled={!!busyAction}
                        onClick={() => {
                          const stroops = parseUsdcSafe(fundAmountUsdc);
                          if (!stroops) {
                            setErrorMsg(
                              "Enter a positive USDC funding amount (up to 7 decimals).",
                            );
                            return;
                          }
                          void handlePrepareAction(
                            { action: "fund", amount: stroops.toString() },
                            "prepare-fund",
                            "fund",
                            undefined,
                            { amount: stroops.toString() },
                          );
                        }}
                      >
                        {busyAction === "prepare-fund"
                          ? "Simulating…"
                          : "Simulate & fund escrow"}
                      </button>
                    </div>
                    {preparedState?.action === "fund" &&
                      renderSimulationPreview(preparedState)}
                  </div>
                )}

              {agreement.role === "resolver" &&
                agreement.escrowContractId &&
                BigInt(agreement.excessAmount) > 0n &&
                agreement.milestones.every(
                  (m) => m.status === "released" || m.status === "resolved",
                ) && (
                  <div className="es-action-box">
                    <span className="nv-label">Reconcile excess balance</span>
                    <p className="es-tabular">
                      Excess available to withdraw:{" "}
                      <strong>
                        {formatStroops(agreement.excessAmount)} USDC
                      </strong>
                    </p>
                    <div className="es-actions">
                      <button
                        className="nv-button"
                        type="button"
                        disabled={!!busyAction}
                        onClick={() =>
                          void handlePrepareAction(
                            {
                              action: "withdraw_excess",
                              amount: agreement.excessAmount,
                            },
                            "prepare-excess",
                            "withdraw_excess",
                            undefined,
                            { amount: agreement.excessAmount },
                          )
                        }
                      >
                        {busyAction === "prepare-excess"
                          ? "Simulating…"
                          : "Simulate excess withdrawal"}
                      </button>
                    </div>
                    {preparedState?.action === "withdraw_excess" &&
                      renderSimulationPreview(preparedState)}
                  </div>
                )}
            </section>

            <section className="es-stack-lg" aria-label="Milestones">
              {agreement.milestones.map((ms) => {
                const releasePreview = ms.recipients
                  ? previewReleaseBreakdown(
                      BigInt(ms.amount),
                      BigInt(agreement.feeBps),
                      ms.recipients,
                    )
                  : null;
                const creditByAddress = new Map(
                  releasePreview?.credits.map((c) => [c.address, c.amount]) ??
                    [],
                );
                const canSubmitDelivery =
                  agreement.role === "creator" &&
                  (ms.status === "ready" || ms.status === "changes") &&
                  !!ms.criteria;
                const canSyncDeliver =
                  agreement.role === "creator" &&
                  ms.status === "review" &&
                  ms.currentVersion > 0 &&
                  !!agreement.escrowContractId;
                const canRequestRevision =
                  agreement.role === "client" &&
                  ms.status === "review" &&
                  ms.revisionsUsed < ms.revisionAllowance &&
                  ms.currentVersion > 0 &&
                  !!ms.criteria;
                const canApprove =
                  agreement.role === "client" &&
                  (ms.status === "review" || ms.status === "overdue") &&
                  !!agreement.escrowContractId;
                const canRelease =
                  agreement.role === "client" &&
                  ms.status === "approved" &&
                  !!agreement.escrowContractId;
                const canDispute =
                  (agreement.role === "client" ||
                    agreement.role === "creator") &&
                  (ms.status === "ready" ||
                    ms.status === "review" ||
                    ms.status === "changes" ||
                    ms.status === "overdue" ||
                    ms.status === "approved") &&
                  !!agreement.escrowContractId;
                const canResolve =
                  agreement.role === "resolver" &&
                  ms.status === "disputed" &&
                  !!agreement.escrowContractId;
                const canPurge =
                  (agreement.role === "resolver" ||
                    agreement.role === "creator") &&
                  ms.status === "resolved" &&
                  !ms.evidencePurged;
                const resolveDraft = resolveInputs[ms.index] ?? {
                  clientUsdc: formatStroops(ms.amount),
                  teamUsdc: "0.00",
                };
                const clientGrossParsed = parseNonNegUsdcSafe(
                  resolveDraft.clientUsdc,
                );
                const teamGrossParsed = parseNonNegUsdcSafe(
                  resolveDraft.teamUsdc,
                );
                const resolveValid =
                  clientGrossParsed !== null &&
                  teamGrossParsed !== null &&
                  clientGrossParsed + teamGrossParsed === BigInt(ms.amount);

                return (
                  <article className="es-milestone" key={ms.index}>
                    <div className="es-row">
                      <div className="es-stack">
                        <span className="nv-label">
                          Milestone {ms.index + 1} · v{ms.currentVersion}
                        </span>
                        <h2 className="nv-title">{ms.title}</h2>
                      </div>
                      <div className="es-badges">
                        <strong className="es-tabular">
                          {formatStroops(ms.amount)} USDC
                        </strong>
                        <span
                          className="nv-status"
                          data-state={milestoneBadgeState(ms.status)}
                        >
                          {ms.status}
                        </span>
                      </div>
                    </div>

                    <p className="nv-muted">
                      {describeMilestoneNextActor(ms.status, agreement.status)}
                    </p>

                    <div className="es-row es-fine es-tabular">
                      <span>
                        Revisions used: {ms.revisionsUsed} /{" "}
                        {ms.revisionAllowance}
                      </span>
                      {ms.reviewDeadline && (
                        <span>Review due: {formatUnix(ms.reviewDeadline)}</span>
                      )}
                    </div>

                    {ms.reviewDeadline && (
                      <p className="es-fine">
                        Overdue reviews never trigger an automatic release.
                      </p>
                    )}

                    {ms.recipients && ms.recipients.length > 0 ? (
                      <div className="es-stack">
                        <span className="nv-label">
                          Payout destinations &amp; estimated net release
                        </span>
                        <ul className="es-list">
                          {ms.recipients.map((r) => {
                            const label =
                              agreement.recipientLabels?.[r.address];
                            const net = creditByAddress.get(r.address);
                            return (
                              <li key={r.address}>
                                <div className="es-row">
                                  <span>
                                    {label ? `${label} · ` : ""}
                                    {formatBps(r.bps)}
                                  </span>
                                  {net !== undefined && (
                                    <strong>
                                      {formatStroops(net)} USDC net
                                    </strong>
                                  )}
                                </div>
                                <code className="es-code nv-muted">
                                  {r.address}
                                </code>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : (
                      ms.ownBps !== undefined && (
                        <div className="es-notice">
                          <span className="nv-label">Your share</span>
                          {ms.status === "released" ||
                          ms.status === "resolved" ? (
                            <p className="es-tabular">
                              <strong>{formatBps(ms.ownBps)}</strong> · Settled
                              net: {formatStroops(ms.ownCredit ?? "0")} USDC
                            </p>
                          ) : (
                            <p className="es-tabular">
                              <strong>{formatBps(ms.ownBps)}</strong> ·
                              Estimated net (if released):{" "}
                              {formatStroops(
                                ((BigInt(ms.amount) -
                                  (BigInt(ms.amount) *
                                    BigInt(agreement.feeBps)) /
                                    10_000n) *
                                  BigInt(ms.ownBps)) /
                                  10_000n,
                              )}{" "}
                              USDC
                            </p>
                          )}
                        </div>
                      )
                    )}

                    {ms.criteria && ms.criteria.length > 0 && (
                      <div className="es-stack">
                        <span className="nv-label">Acceptance criteria</span>
                        <ul className="es-list">
                          {ms.criteria.map((c) => (
                            <li key={c.id}>
                              <strong>{c.label}</strong>
                              <span className="es-fine">
                                Required evidence: {c.requiredEvidence}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {ms.hasLockedDelivery && !ms.unlockedDelivery && (
                      <div className="es-action-box">
                        <div className="es-row">
                          <span className="nv-label">Deliverable vault</span>
                          <span className="nv-status" data-state="held">
                            Locked until release
                          </span>
                        </div>
                        <p>
                          {ms.deliveryPreview ??
                            "Final deliverable files are attached to this milestone."}
                        </p>
                        <p className="es-fine">
                          Approval does not unlock final files. The link stays
                          hidden on the server until release or awarded
                          resolution settles on Stellar.
                        </p>
                      </div>
                    )}

                    {ms.unlockedDelivery &&
                      isSafeHttpsUrl(ms.unlockedDelivery.url) && (
                        <div className="es-action-box">
                          <div className="es-row">
                            <span className="nv-label">Deliverable vault</span>
                            <span className="nv-status" data-state="success">
                              Unlocked
                            </span>
                          </div>
                          {ms.deliveryPreview && (
                            <p className="es-fine">{ms.deliveryPreview}</p>
                          )}
                          {ms.unlockedDelivery.note && (
                            <p>{ms.unlockedDelivery.note}</p>
                          )}
                          <div className="es-actions">
                            <a
                              className="nv-button"
                              href={ms.unlockedDelivery.url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              Open final deliverable
                            </a>
                          </div>
                        </div>
                      )}

                    {(ms.evidencePurged ||
                      (ms.submissions && ms.submissions.length > 0) ||
                      (ms.feedback && ms.feedback.length > 0)) && (
                      <div className="es-stack">
                        <span className="nv-label">
                          Evidence &amp; revision history
                        </span>
                        {ms.evidencePurged ? (
                          <p className="es-fine">
                            Dispute evidence purged after resolution.
                          </p>
                        ) : (
                          <>
                            {ms.submissions && ms.submissions.length > 0 && (
                              <ul className="es-list">
                                {ms.submissions.map((sub) => (
                                  <li key={sub.version}>
                                    <div className="es-row">
                                      <strong>Submission v{sub.version}</strong>
                                      <span className="es-fine">
                                        {formatUnix(sub.submittedAt)}
                                      </span>
                                    </div>
                                    {sub.evidence.map((ev) => (
                                      <div
                                        className="es-row"
                                        key={`${sub.version}-${ev.criterionId}`}
                                      >
                                        <span className="es-fine">
                                          {ev.criterionId}
                                        </span>
                                        {isSafeHttpsUrl(ev.reference) ? (
                                          <a
                                            className="es-code es-evidence-link"
                                            href={ev.reference}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                          >
                                            {ev.reference}
                                          </a>
                                        ) : (
                                          <code className="es-code">
                                            {ev.reference}
                                          </code>
                                        )}
                                      </div>
                                    ))}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {ms.feedback && ms.feedback.length > 0 && (
                              <ul className="es-list">
                                {ms.feedback.map((fb, idx) => (
                                  <li key={`${fb.targetVersion}-${idx}`}>
                                    <div className="es-row">
                                      <strong>
                                        Revision requested on v
                                        {fb.targetVersion}
                                      </strong>
                                      <span className="es-fine">
                                        {formatUnix(fb.requestedAt)}
                                      </span>
                                    </div>
                                    <p className="es-fine">
                                      Unmet: {fb.unmetCriteria.join(", ")}
                                    </p>
                                    <p>{fb.reason}</p>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    {(ms.status === "released" || ms.status === "resolved") && (
                      <div className="es-notice" data-tone="positive">
                        <span className="nv-label">Settled receipt</span>
                        <div className="es-row es-tabular">
                          <span>Released</span>
                          <strong>
                            {formatStroops(ms.settledReleased)} USDC
                          </strong>
                        </div>
                        <div className="es-row es-tabular">
                          <span>Returned</span>
                          <strong>
                            {formatStroops(ms.settledReturned)} USDC
                          </strong>
                        </div>
                        <div className="es-row es-tabular">
                          <span>Escrow fee (0.3%)</span>
                          <strong>{formatStroops(ms.settledFee)} USDC</strong>
                        </div>
                        <div className="es-row es-tabular">
                          <span>Novo fee</span>
                          <strong>0.00 USDC</strong>
                        </div>
                        {ms.settledLedger && (
                          <div className="es-row es-tabular">
                            <span>Ledger</span>
                            <strong>#{ms.settledLedger}</strong>
                          </div>
                        )}
                        {ms.settledCredits && ms.settledCredits.length > 0 && (
                          <ul className="es-list es-receipt-credits">
                            {ms.settledCredits.map((c) => (
                              <li key={c.address}>
                                <div className="es-row">
                                  <code className="es-code">{c.address}</code>
                                  <strong>
                                    {formatStroops(c.amount)} USDC
                                  </strong>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                        {ms.settledTxHash && (
                          <div className="es-actions">
                            <a
                              className="nv-button"
                              data-kind="outline"
                              href={getExplorerTxUrl(ms.settledTxHash)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              View on Stellar Expert
                            </a>
                          </div>
                        )}
                      </div>
                    )}

                    {canSubmitDelivery && ms.criteria && (
                      <div className="es-action-box">
                        <span className="nv-label">
                          Submit delivery evidence
                        </span>
                        {ms.criteria.map((c) => (
                          <div className="es-field-group" key={c.id}>
                            <label htmlFor={`del-${ms.index}-${c.id}`}>
                              {c.label} ({c.requiredEvidence})
                            </label>
                            <input
                              id={`del-${ms.index}-${c.id}`}
                              className="nv-field"
                              placeholder="https://… or artifact hash"
                              value={deliveryInputs[ms.index]?.[c.id] ?? ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDeliveryInputs((prev) => ({
                                  ...prev,
                                  [ms.index]: {
                                    ...(prev[ms.index] ?? {}),
                                    [c.id]: val,
                                  },
                                }));
                              }}
                            />
                          </div>
                        ))}
                        <div className="es-field-group">
                          <label htmlFor={`del-locked-url-${ms.index}`}>
                            Locked final deliverable URL (optional, https://)
                          </label>
                          <input
                            id={`del-locked-url-${ms.index}`}
                            className="nv-field"
                            type="url"
                            maxLength={2048}
                            placeholder="https://drive.example.com/final-milestone.zip"
                            value={lockedDeliveryInputs[ms.index]?.url ?? ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setLockedDeliveryInputs((prev) => ({
                                ...prev,
                                [ms.index]: {
                                  url: val,
                                  preview: prev[ms.index]?.preview ?? "",
                                  note: prev[ms.index]?.note ?? "",
                                },
                              }));
                            }}
                          />
                        </div>
                        <div className="es-field-group">
                          <label htmlFor={`del-locked-preview-${ms.index}`}>
                            Public preview note (shown while locked)
                          </label>
                          <input
                            id={`del-locked-preview-${ms.index}`}
                            className="nv-field"
                            maxLength={280}
                            placeholder="Editable Figma frames + exported assets"
                            value={
                              lockedDeliveryInputs[ms.index]?.preview ?? ""
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              setLockedDeliveryInputs((prev) => ({
                                ...prev,
                                [ms.index]: {
                                  url: prev[ms.index]?.url ?? "",
                                  preview: val,
                                  note: prev[ms.index]?.note ?? "",
                                },
                              }));
                            }}
                          />
                        </div>
                        <div className="es-field-group">
                          <label htmlFor={`del-locked-note-${ms.index}`}>
                            Unlock note (shown after release)
                          </label>
                          <input
                            id={`del-locked-note-${ms.index}`}
                            className="nv-field"
                            maxLength={280}
                            placeholder="Source files and license included."
                            value={lockedDeliveryInputs[ms.index]?.note ?? ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setLockedDeliveryInputs((prev) => ({
                                ...prev,
                                [ms.index]: {
                                  url: prev[ms.index]?.url ?? "",
                                  preview: prev[ms.index]?.preview ?? "",
                                  note: val,
                                },
                              }));
                            }}
                          />
                        </div>
                        <div className="es-actions">
                          <button
                            className="nv-button"
                            type="button"
                            disabled={!!busyAction}
                            onClick={() => void handleDeliverEvidence(ms)}
                          >
                            {busyAction === `deliver-${ms.index}`
                              ? "Submitting…"
                              : "Submit delivery evidence"}
                          </button>
                        </div>
                      </div>
                    )}

                    {canSyncDeliver && (
                      <div className="es-action-box">
                        <span className="nv-label">On-chain delivery sync</span>
                        <div className="es-actions">
                          <button
                            className="nv-button"
                            data-kind="outline"
                            type="button"
                            disabled={!!busyAction}
                            onClick={() =>
                              void handlePrepareAction(
                                {
                                  action: "deliver",
                                  milestoneIndex: ms.index,
                                  evidenceRef: `v${ms.currentVersion}`,
                                },
                                `prepare-deliver-${ms.index}`,
                                "deliver",
                                ms.index,
                              )
                            }
                          >
                            {busyAction === `prepare-deliver-${ms.index}`
                              ? "Simulating…"
                              : "Sync delivery on-chain"}
                          </button>
                        </div>
                        {preparedState?.action === "deliver" &&
                          preparedState.milestoneIndex === ms.index &&
                          renderSimulationPreview(preparedState)}
                      </div>
                    )}

                    {agreement.role === "client" && ms.status === "overdue" && (
                      <div className="es-notice" data-tone="warning">
                        <strong>Revision window closed</strong>
                        <p>
                          This review is overdue. Bounded revisions are closed;
                          you may approve the delivery or escalate to the 2-of-3
                          resolver.
                        </p>
                      </div>
                    )}

                    {agreement.role === "client" &&
                      ms.status === "review" &&
                      ms.revisionsUsed >= ms.revisionAllowance && (
                        <div className="es-notice" data-tone="warning">
                          <strong>No revision rounds remaining</strong>
                          <p>
                            All {ms.revisionAllowance} agreed revisions were
                            used. Approve delivery or open a dispute.
                          </p>
                        </div>
                      )}

                    {canRequestRevision && ms.criteria && (
                      <div className="es-action-box">
                        <span className="nv-label">
                          Request bounded revision ({ms.revisionsUsed}/
                          {ms.revisionAllowance} used)
                        </span>
                        <div className="es-stack">
                          {ms.criteria.map((c) => {
                            const selected = (
                              revisionCriteria[ms.index] ?? []
                            ).includes(c.id);
                            return (
                              <label className="es-check-row" key={c.id}>
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setRevisionCriteria((prev) => {
                                      const cur = prev[ms.index] ?? [];
                                      const next = checked
                                        ? [...cur, c.id]
                                        : cur.filter((id) => id !== c.id);
                                      return { ...prev, [ms.index]: next };
                                    });
                                  }}
                                />
                                <span>{c.label}</span>
                              </label>
                            );
                          })}
                        </div>
                        <div className="es-field-group">
                          <label htmlFor={`rev-reason-${ms.index}`}>
                            Revision notes
                          </label>
                          <textarea
                            id={`rev-reason-${ms.index}`}
                            className="nv-field es-textarea"
                            placeholder="Explain which agreed criterion was not met."
                            value={revisionReasons[ms.index] ?? ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setRevisionReasons((prev) => ({
                                ...prev,
                                [ms.index]: val,
                              }));
                            }}
                          />
                        </div>
                        <div className="es-actions">
                          <button
                            className="nv-button"
                            data-kind="outline"
                            type="button"
                            disabled={!!busyAction}
                            onClick={() => void handleRequestRevision(ms)}
                          >
                            {busyAction === `revision-${ms.index}`
                              ? "Submitting…"
                              : "Request revision"}
                          </button>
                        </div>
                      </div>
                    )}

                    {(canApprove || canRelease) && (
                      <div className="es-action-box">
                        <span className="nv-label">
                          {canApprove
                            ? "Step 1 of 2 · Approve delivery"
                            : "Step 2 of 2 · Release funds"}
                        </span>
                        <p className="es-fine">
                          {canApprove
                            ? "Approving records acceptance on-chain without moving funds. Release funds is a separate signature."
                            : "Releasing transfers the net team payout after the 0.3% Trustless Work escrow fee. Novo fee is 0.00 USDC."}
                        </p>
                        <div className="es-actions">
                          {canApprove && (
                            <button
                              className="nv-button"
                              type="button"
                              disabled={!!busyAction}
                              onClick={() =>
                                void handlePrepareAction(
                                  {
                                    action: "approve",
                                    milestoneIndex: ms.index,
                                  },
                                  `prepare-approve-${ms.index}`,
                                  "approve",
                                  ms.index,
                                )
                              }
                            >
                              {busyAction === `prepare-approve-${ms.index}`
                                ? "Simulating…"
                                : "Approve delivery"}
                            </button>
                          )}
                          {canRelease && (
                            <button
                              className="nv-button"
                              type="button"
                              disabled={!!busyAction}
                              onClick={() =>
                                void handlePrepareAction(
                                  {
                                    action: "release",
                                    milestoneIndex: ms.index,
                                  },
                                  `prepare-release-${ms.index}`,
                                  "release",
                                  ms.index,
                                )
                              }
                            >
                              {busyAction === `prepare-release-${ms.index}`
                                ? "Simulating…"
                                : "Release funds"}
                            </button>
                          )}
                        </div>
                        {(preparedState?.action === "approve" ||
                          preparedState?.action === "release") &&
                          preparedState.milestoneIndex === ms.index &&
                          renderSimulationPreview(preparedState)}
                      </div>
                    )}

                    {canDispute && (
                      <details
                        className="es-details"
                        open={ms.status === "overdue"}
                      >
                        <summary>
                          <span>
                            {ms.status === "overdue"
                              ? "Escalate overdue review"
                              : "Open dispute"}
                          </span>
                          <span className="nv-label">2-of-3 resolver</span>
                        </summary>
                        <div className="es-details-body">
                          <div className="es-field-group">
                            <label htmlFor={`disp-reason-${ms.index}`}>
                              Dispute reason
                            </label>
                            <textarea
                              id={`disp-reason-${ms.index}`}
                              className="nv-field es-textarea"
                              placeholder="Summarize the disagreement for the resolver."
                              value={disputeReasons[ms.index] ?? ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDisputeReasons((prev) => ({
                                  ...prev,
                                  [ms.index]: val,
                                }));
                              }}
                            />
                          </div>
                          <div className="es-actions">
                            <button
                              className="nv-button"
                              data-kind="outline"
                              type="button"
                              disabled={!!busyAction}
                              onClick={() => {
                                const reason = (
                                  disputeReasons[ms.index] ?? ""
                                ).trim();
                                if (!reason) {
                                  setErrorMsg(
                                    "Enter a reason before opening a dispute.",
                                  );
                                  return;
                                }
                                void handlePrepareAction(
                                  {
                                    action: "dispute",
                                    milestoneIndex: ms.index,
                                    reason,
                                  },
                                  `prepare-dispute-${ms.index}`,
                                  "dispute",
                                  ms.index,
                                  { reason },
                                );
                              }}
                            >
                              {busyAction === `prepare-dispute-${ms.index}`
                                ? "Simulating…"
                                : ms.status === "overdue"
                                  ? "Escalate overdue review"
                                  : "Open dispute"}
                            </button>
                          </div>
                          {preparedState?.action === "dispute" &&
                            preparedState.milestoneIndex === ms.index &&
                            renderSimulationPreview(preparedState)}
                        </div>
                      </details>
                    )}

                    {canResolve && (
                      <div className="es-action-box">
                        <span className="nv-label">
                          Resolver panel · 2-of-3 multisig
                        </span>
                        {ms.disputeReason && (
                          <p className="es-fine">
                            Dispute reason: {ms.disputeReason}
                          </p>
                        )}
                        <div className="es-actions">
                          <button
                            className="nv-button"
                            data-kind="outline"
                            type="button"
                            onClick={() => {
                              setResolveInputs((prev) => ({
                                ...prev,
                                [ms.index]: {
                                  clientUsdc: formatStroops(ms.amount),
                                  teamUsdc: "0.00",
                                },
                              }));
                              setPreparedState(null);
                            }}
                          >
                            100% client refund
                          </button>
                          <button
                            className="nv-button"
                            data-kind="outline"
                            type="button"
                            onClick={() => {
                              const gross = BigInt(ms.amount);
                              const half = gross / 2n;
                              const other = gross - half;
                              setResolveInputs((prev) => ({
                                ...prev,
                                [ms.index]: {
                                  clientUsdc: formatStroops(half),
                                  teamUsdc: formatStroops(other),
                                },
                              }));
                              setPreparedState(null);
                            }}
                          >
                            50/50 split
                          </button>
                          <button
                            className="nv-button"
                            data-kind="outline"
                            type="button"
                            onClick={() => {
                              setResolveInputs((prev) => ({
                                ...prev,
                                [ms.index]: {
                                  clientUsdc: "0.00",
                                  teamUsdc: formatStroops(ms.amount),
                                },
                              }));
                              setPreparedState(null);
                            }}
                          >
                            100% team award
                          </button>
                        </div>
                        <div className="es-fields-2">
                          <div className="es-field-group">
                            <label htmlFor={`res-client-${ms.index}`}>
                              Client refund (gross USDC)
                            </label>
                            <input
                              id={`res-client-${ms.index}`}
                              className="nv-field"
                              inputMode="decimal"
                              value={resolveDraft.clientUsdc}
                              onChange={(e) => {
                                const val = e.target.value;
                                setResolveInputs((prev) => ({
                                  ...prev,
                                  [ms.index]: {
                                    ...resolveDraft,
                                    clientUsdc: val,
                                  },
                                }));
                                setPreparedState(null);
                              }}
                            />
                          </div>
                          <div className="es-field-group">
                            <label htmlFor={`res-team-${ms.index}`}>
                              Team award (gross USDC)
                            </label>
                            <input
                              id={`res-team-${ms.index}`}
                              className="nv-field"
                              inputMode="decimal"
                              value={resolveDraft.teamUsdc}
                              onChange={(e) => {
                                const val = e.target.value;
                                setResolveInputs((prev) => ({
                                  ...prev,
                                  [ms.index]: {
                                    ...resolveDraft,
                                    teamUsdc: val,
                                  },
                                }));
                                setPreparedState(null);
                              }}
                            />
                          </div>
                        </div>
                        {!resolveValid && (
                          <p className="es-error">
                            Client refund + team award must equal{" "}
                            {formatStroops(ms.amount)} USDC.
                          </p>
                        )}
                        <div className="es-actions">
                          <button
                            className="nv-button"
                            type="button"
                            disabled={!!busyAction || !resolveValid}
                            onClick={() => {
                              if (
                                clientGrossParsed === null ||
                                teamGrossParsed === null
                              ) {
                                return;
                              }
                              void handlePrepareAction(
                                {
                                  action: "resolve",
                                  milestoneIndex: ms.index,
                                  clientGross: clientGrossParsed.toString(),
                                  teamGross: teamGrossParsed.toString(),
                                },
                                `prepare-resolve-${ms.index}`,
                                "resolve",
                                ms.index,
                                {
                                  clientGross: clientGrossParsed.toString(),
                                  teamGross: teamGrossParsed.toString(),
                                },
                              );
                            }}
                          >
                            {busyAction === `prepare-resolve-${ms.index}`
                              ? "Simulating…"
                              : "Simulate resolution"}
                          </button>
                        </div>
                        {preparedState?.action === "resolve" &&
                          preparedState.milestoneIndex === ms.index &&
                          renderSimulationPreview(preparedState)}
                      </div>
                    )}

                    {canPurge && (
                      <div className="es-actions">
                        <button
                          className="nv-button"
                          data-kind="outline"
                          type="button"
                          disabled={!!busyAction}
                          onClick={() => void handlePurgeEvidence(ms.index)}
                        >
                          {busyAction === `purge-${ms.index}`
                            ? "Purging…"
                            : "Purge dispute evidence"}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          </main>
        )}
      </div>
    </div>
  );
}
