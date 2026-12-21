"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import logo from "../../../design/novo.svg";
import {
  getExplorerTxUrl,
  getNetworkDisplayName,
} from "../../../lib/network-config";
import type { connect as connectWallet } from "../../../lib/wallet-login";
import "./checkout.css";

type WalletHandle = Awaited<ReturnType<typeof connectWallet>>;

type Credit = { address: string; amount: string };
type Attempt = {
  txHash: string;
  payer: string;
  authorizedPrice: string;
  status: "pending" | "confirmed" | "failed";
  ledger?: number;
};

type DirectLinkPayload = {
  linkId: string;
  network: string;
  contractId: string;
  asset: string;
  assetSymbol: string;
  merchantName: string | null;
  title: string | null;
  base: string;
  early?: { amount: string; cutoff: string };
  expiresAt: string;
  recipients: { address: string; bps: number }[];
  state:
    | { status: "open" }
    | { status: "cancelled" }
    | {
        status: "paid";
        receipt: {
          payer: string;
          price: string;
          at: string;
          credits: Credit[];
        };
      };
  window: "early" | "base" | "expired";
  ledger: number;
  ledgerTime: string;
  deploymentVerified: boolean;
  novoFeeStroops: "0";
  currentPrice?: string;
  currentCredits?: Credit[];
  latestAttempt?: Attempt;
  delivery?: {
    locked: boolean;
    preview?: string;
    unlocked?: { url: string; note?: string };
  };
};

function isSafeHttpsUrl(raw: string): boolean {
  try {
    return new URL(raw).protocol === "https:";
  } catch {
    return false;
  }
}

type PreparedPayload = {
  xdr: string;
  txHash: string;
  networkFeeStroops: string;
  novoFeeStroops: "0";
  authorizedPrice: string;
  credits: Credit[];
};

const STROOPS = 10_000_000n;

function formatDecimalStroops(raw: string): string {
  const value = BigInt(raw);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / STROOPS;
  const frac = (abs % STROOPS)
    .toString()
    .padStart(7, "0")
    .replace(/0+$/, "")
    .padEnd(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

function formatXlmFee(raw: string): string {
  const value = BigInt(raw);
  const whole = value / STROOPS;
  const frac = (value % STROOPS).toString().padStart(7, "0").replace(/0+$/, "");
  return `${whole.toString()}.${frac || "0"}`;
}

function formatBps(bps: number): string {
  const whole = Math.floor(bps / 100);
  const rem = bps % 100;
  return rem === 0
    ? `${whole}%`
    : `${whole}.${String(rem).padStart(2, "0").replace(/0$/, "")}%`;
}

function formatTimestamp(unixSeconds: string): string {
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

export function DirectCheckout({ linkId }: { linkId: string }) {
  const [link, setLink] = useState<DirectLinkPayload | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);

  const [wallet, setWallet] = useState<WalletHandle | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [prepared, setPrepared] = useState<PreparedPayload | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);

  const [pendingTxHash, setPendingTxHash] = useState<string | null>(null);
  const [confirmedTxHash, setConfirmedTxHash] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [announcement, setAnnouncement] = useState("Checking payment…");

  const abortRef = useRef<AbortController | null>(null);

  const announce = useCallback((message: string) => {
    setAnnouncement(message);
  }, []);

  const loadLink = useCallback(
    async (payerAddress?: string) => {
      const query = payerAddress
        ? `?payer=${encodeURIComponent(payerAddress)}`
        : "";
      const response = await fetch(
        `/api/direct/${encodeURIComponent(linkId)}${query}`,
        {
          cache: "no-store",
          redirect: "error",
        },
      );
      if (!response.ok) {
        const err = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(err.error ?? "Payment link unavailable.");
      }
      const data = (await response.json()) as DirectLinkPayload;
      setLink(data);
      if (data.latestAttempt?.status === "pending") {
        setPendingTxHash(data.latestAttempt.txHash);
        announce("Waiting for confirmation.");
      } else if (data.latestAttempt?.status === "confirmed") {
        setConfirmedTxHash(data.latestAttempt.txHash);
        setPendingTxHash(null);
      }
      return data;
    },
    [linkId, announce],
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadLink()
      .then((data) => {
        if (!active) return;
        setLoadError("");
        if (data.state.status === "paid") announce("Payment confirmed.");
        else if (data.state.status === "cancelled")
          announce("Payment link cancelled.");
        else if (data.window === "expired") announce("Payment link expired.");
        else announce("Payment link ready to review.");
      })
      .catch((error: unknown) => {
        if (!active) return;
        const msg =
          error instanceof Error ? error.message : "Payment link unavailable.";
        setLoadError(msg);
        announce(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [loadLink, announce]);

  const preparePayment = useCallback(
    async (handle: WalletHandle, priceStroops: string) => {
      setPreparing(true);
      setPrepared(null);
      try {
        const response = await fetch(
          `/api/direct/${encodeURIComponent(linkId)}/prepare`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            redirect: "error",
            body: JSON.stringify({
              payer: handle.identity.account,
              authorizedPrice: priceStroops,
            }),
          },
        );
        const body = (await response
          .json()
          .catch(() => ({}))) as PreparedPayload & {
          code?: string;
          error?: string;
          txHash?: string;
          currentPrice?: string;
        };
        if (
          response.status === 409 &&
          body.code === "ATTEMPT_PENDING" &&
          body.txHash
        ) {
          setPendingTxHash(body.txHash);
          setNotice("A payment attempt is already waiting for confirmation.");
          announce("Waiting for confirmation.");
          return;
        }
        if (response.status === 409 && body.code === "PRICE_CHANGED") {
          setNotice(
            body.currentPrice
              ? `Price updated to ${formatDecimalStroops(body.currentPrice)} USDC. Review and confirm the new amount.`
              : "The payable price changed. Review the updated amount before signing.",
          );
          announce("Price changed. Review the updated total before signing.");
          await loadLink(handle.identity.account);
          return;
        }
        if (!response.ok) {
          setNotice(body.error ?? "Could not prepare payment transaction.");
          announce(body.error ?? "Could not prepare payment transaction.");
          return;
        }
        setPrepared(body);
      } catch {
        setNotice("Could not reach Stellar Testnet to estimate fees.");
      } finally {
        setPreparing(false);
      }
    },
    [linkId, loadLink, announce],
  );

  useEffect(() => {
    if (
      !wallet ||
      !link ||
      !link.deploymentVerified ||
      link.state.status !== "open" ||
      link.window === "expired" ||
      !link.currentPrice ||
      pendingTxHash
    ) {
      return;
    }
    if (prepared && prepared.authorizedPrice === link.currentPrice) return;
    void preparePayment(wallet, link.currentPrice);
  }, [wallet, link, pendingTxHash, prepared, preparePayment]);

  async function handleConnect() {
    const controller = new AbortController();
    abortRef.current = controller;
    setConnecting(true);
    setNotice("");
    try {
      const { connect } = await import("../../../lib/wallet-login");
      const handle = await connect(controller.signal);
      if (controller.signal.aborted) return;
      setWallet(handle);
      announce("Wallet connected on Stellar Testnet.");
      await loadLink(handle.identity.account);
    } catch (error: unknown) {
      if (!controller.signal.aborted) {
        const msg =
          error instanceof Error
            ? error.message
            : "Could not connect wallet. Try again.";
        setNotice(msg);
        announce(msg);
      }
    } finally {
      if (!controller.signal.aborted) setConnecting(false);
    }
  }

  function handleDisconnect() {
    abortRef.current?.abort();
    abortRef.current = null;
    setWallet(null);
    setPrepared(null);
    setNotice("");
    announce("Wallet disconnected.");
  }

  async function handlePay() {
    if (
      !wallet ||
      !prepared ||
      !link?.currentPrice ||
      submitting ||
      pendingTxHash
    ) {
      return;
    }
    setSubmitting(true);
    setNotice("");
    announce("Review the payment in your wallet…");
    try {
      const live = await wallet.read();
      if (
        live.account !== wallet.identity.account ||
        live.network !== wallet.identity.network
      ) {
        handleDisconnect();
        setNotice("Wallet account or network changed. Reconnect to continue.");
        return;
      }

      let signedXdr: string;
      try {
        signedXdr = await wallet.sign(prepared.xdr);
      } catch {
        setNotice("Signature cancelled. No payment was submitted.");
        announce("Signature cancelled. No payment was submitted.");
        return;
      }

      const response = await fetch(
        `/api/direct/${encodeURIComponent(linkId)}/submit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          redirect: "error",
          body: JSON.stringify({
            payer: wallet.identity.account,
            authorizedPrice: prepared.authorizedPrice,
            signedXdr,
          }),
        },
      );
      const body = (await response.json().catch(() => ({}))) as {
        status?: "confirmed" | "pending" | "failed";
        txHash?: string;
        code?: string;
        error?: string;
      };
      if (response.status === 409 && body.code === "ATTEMPT_PENDING") {
        if (body.txHash) setPendingTxHash(body.txHash);
        setNotice("A payment attempt is already waiting for confirmation.");
        return;
      }
      if (body.status === "confirmed" && body.txHash) {
        setConfirmedTxHash(body.txHash);
        setPendingTxHash(null);
        setPrepared(null);
        announce("Payment confirmed.");
        await loadLink(wallet.identity.account);
        return;
      }
      if (response.status === 202 || body.status === "pending") {
        if (body.txHash) setPendingTxHash(body.txHash);
        setPrepared(null);
        setNotice("Waiting for confirmation on Stellar Testnet.");
        announce("Waiting for confirmation.");
        return;
      }
      setPrepared(null);
      setNotice(body.error ?? "Payment failed. Review terms before retrying.");
      announce("Payment failed.");
      await loadLink(wallet.identity.account);
    } catch {
      setPendingTxHash(prepared.txHash);
      setPrepared(null);
      setNotice(
        "Connection dropped while submitting. Check payment status before retrying.",
      );
      announce("Waiting for confirmation.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCheckStatus() {
    if (!pendingTxHash || checkingStatus) return;
    setCheckingStatus(true);
    try {
      const response = await fetch(
        `/api/direct/${encodeURIComponent(linkId)}/status?txHash=${encodeURIComponent(pendingTxHash)}`,
        { cache: "no-store", redirect: "error" },
      );
      const body = (await response.json().catch(() => ({}))) as {
        status?: "confirmed" | "pending" | "failed";
        error?: string;
      };
      if (body.status === "confirmed") {
        setConfirmedTxHash(pendingTxHash);
        setPendingTxHash(null);
        setNotice("");
        announce("Payment confirmed.");
        await loadLink(wallet?.identity.account);
      } else if (body.status === "failed") {
        setPendingTxHash(null);
        setPrepared(null);
        setNotice(
          body.error ?? "Attempt failed on Testnet. You may review and retry.",
        );
        announce("Payment attempt failed.");
        await loadLink(wallet?.identity.account);
      } else {
        setNotice("Still waiting for Testnet confirmation.");
      }
    } catch {
      setNotice("Could not check status right now. Try again shortly.");
    } finally {
      setCheckingStatus(false);
    }
  }

  const savingsStroops =
    link?.early && link.window === "early"
      ? (BigInt(link.base) - BigInt(link.early.amount)).toString()
      : null;

  const displayedPrice =
    link?.state.status === "paid"
      ? link.state.receipt.price
      : (link?.currentPrice ?? link?.base ?? null);

  const displayedCredits =
    link?.state.status === "paid"
      ? link.state.receipt.credits
      : (prepared?.credits ?? link?.currentCredits ?? null);

  const statusBadge = (() => {
    if (!link) return null;
    if (link.state.status === "paid")
      return { state: "success", label: "Paid" };
    if (link.state.status === "cancelled")
      return { state: "error", label: "Cancelled" };
    if (pendingTxHash)
      return { state: "pending", label: "Waiting for confirmation" };
    if (link.window === "expired") return { state: "error", label: "Expired" };
    if (!link.deploymentVerified)
      return { state: "error", label: "Verification required" };
    if (link.window === "early" && savingsStroops)
      return {
        state: "success",
        label: `Early price · Save ${formatDecimalStroops(savingsStroops)} USDC`,
      };
    return { state: "neutral", label: "Open" };
  })();

  const isPayable =
    !!link &&
    link.state.status === "open" &&
    link.window !== "expired" &&
    link.deploymentVerified &&
    !pendingTxHash;

  const networkLabel = getNetworkDisplayName();

  return (
    <div className="direct-checkout" data-surface="ice">
      <div className="dc-top">
        <Link className="dc-brand" href="/" aria-label="Novo home">
          <Image src={logo} alt="Novo" width={114} height={34} unoptimized />
        </Link>
        <span className="nv-label">{networkLabel}</span>
      </div>

      <div className="dc-sr-only" aria-live="polite" role="status">
        {announcement}
      </div>

      <main className="dc-receipt" data-surface="white">
        {loading && (
          <div className="dc-stack">
            <span className="nv-label">Direct payment / Link #{linkId}</span>
            <div className="dc-amount-slot">
              <span className="nv-muted">Checking payment…</span>
            </div>
            <hr className="dc-rule" />
            <p className="nv-muted">Reading live terms from {networkLabel}.</p>
          </div>
        )}

        {!loading && loadError && (
          <div className="dc-stack">
            <span className="nv-status" data-state="error">
              Unavailable
            </span>
            <h1 className="nv-title">Payment link unavailable</h1>
            <p className="nv-muted">{loadError}</p>
          </div>
        )}

        {!loading && link && (
          <>
            <div className="dc-row">
              <div className="dc-stack">
                <h1 className="nv-title">
                  {link.merchantName ?? "Direct payment"}
                </h1>
                <p className="nv-muted">
                  {link.title ?? `Direct link #${link.linkId}`}
                </p>
              </div>
              {statusBadge && (
                <span className="nv-status" data-state={statusBadge.state}>
                  {statusBadge.label}
                </span>
              )}
            </div>

            {!link.deploymentVerified && (
              <div className="dc-notice">
                <strong>Contract verification mismatch</strong>
                <p className="nv-muted">
                  Signing is blocked until the pinned {networkLabel} contract
                  and USDC asset match. Previously confirmed receipts remain
                  readable.
                </p>
              </div>
            )}

            <hr className="dc-rule-strong" />

            <div className="dc-stack">
              <span className="nv-label">
                {link.state.status === "paid" ? "Amount paid" : "Amount due"}
              </span>
              <div className="dc-amount-slot">
                {displayedPrice && (
                  <>
                    <span className="nv-money">
                      {formatDecimalStroops(displayedPrice)}
                    </span>
                    <span className="dc-unit">{link.assetSymbol}</span>
                  </>
                )}
              </div>
            </div>

            <div className="dc-meta">
              {link.state.status !== "paid" && (
                <>
                  {link.early && (
                    <div className="dc-meta-row">
                      <span className="nv-muted">Early-bird cutoff</span>
                      <strong>{formatTimestamp(link.early.cutoff)}</strong>
                    </div>
                  )}
                  {link.early && link.window === "early" && (
                    <div className="dc-meta-row">
                      <span className="nv-muted">Price after cutoff</span>
                      <strong>
                        {formatDecimalStroops(link.base)} {link.assetSymbol}
                      </strong>
                    </div>
                  )}
                  <div className="dc-meta-row">
                    <span className="nv-muted">Expires</span>
                    <strong>{formatTimestamp(link.expiresAt)}</strong>
                  </div>
                </>
              )}
              <div className="dc-meta-row">
                <span className="nv-muted">Novo fee</span>
                <strong>0.00 {link.assetSymbol}</strong>
              </div>
              {prepared && isPayable && (
                <div className="dc-meta-row">
                  <span className="nv-muted">Estimated network fee</span>
                  <strong>
                    {formatXlmFee(prepared.networkFeeStroops)} XLM
                  </strong>
                </div>
              )}
            </div>

            <details className="dc-details">
              <summary>
                <span>View payment distribution</span>
                <span className="nv-label">{link.recipients.length}</span>
              </summary>
              <div className="dc-details-body">
                {link.recipients.length === 2 && (
                  <div className="nv-split" aria-hidden="true">
                    <div
                      style={{
                        width: `${(link.recipients[0]?.bps ?? 0) / 100}%`,
                      }}
                    >
                      {formatBps(link.recipients[0]?.bps ?? 0)}
                    </div>
                    <div
                      style={{
                        width: `${(link.recipients[1]?.bps ?? 0) / 100}%`,
                      }}
                    >
                      {formatBps(link.recipients[1]?.bps ?? 0)}
                    </div>
                  </div>
                )}
                <ul className="dc-recipients">
                  {link.recipients.map((recipient, idx) => {
                    const credit = displayedCredits?.[idx];
                    return (
                      <li key={recipient.address}>
                        <div className="dc-meta-row">
                          <span>{formatBps(recipient.bps)}</span>
                          <strong>
                            {credit
                              ? `${formatDecimalStroops(credit.amount)} ${link.assetSymbol}`
                              : "—"}
                          </strong>
                        </div>
                        <code className="dc-code nv-muted">
                          {recipient.address}
                        </code>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </details>

            {notice && (
              <div className="dc-notice">
                <strong>{notice}</strong>
              </div>
            )}

            {link.delivery && link.delivery.locked && (
              <div className="dc-vault">
                <div className="dc-row">
                  <span className="nv-label">Deliverable vault</span>
                  <span className="nv-status" data-state="held">
                    Locked until paid
                  </span>
                </div>
                <div className="dc-vault-preview">
                  <span className="dc-vault-stamp">PREVIEW · UNPAID</span>
                  <p>
                    {link.delivery.preview ??
                      "Final files are attached to this payment link."}
                  </p>
                </div>
                <p className="dc-fine">
                  The final deliverable link stays on the server until Stellar
                  confirms this USDC payment.
                </p>
              </div>
            )}

            {link.state.status === "paid" &&
              link.delivery?.unlocked &&
              isSafeHttpsUrl(link.delivery.unlocked.url) && (
                <div className="dc-vault" data-unlocked="true">
                  <div className="dc-row">
                    <span className="nv-label">Deliverable vault</span>
                    <span className="nv-status" data-state="success">
                      Unlocked
                    </span>
                  </div>
                  {link.delivery.preview && (
                    <p className="dc-fine">{link.delivery.preview}</p>
                  )}
                  {link.delivery.unlocked.note && (
                    <p>{link.delivery.unlocked.note}</p>
                  )}
                  <a
                    className="nv-button"
                    href={link.delivery.unlocked.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open final deliverable
                  </a>
                </div>
              )}

            {link.state.status === "paid" && (
              <div className="dc-notice">
                <span className="nv-label">Verified receipt</span>
                <div className="dc-meta">
                  <div className="dc-meta-row">
                    <span className="nv-muted">Paid at</span>
                    <strong>{formatTimestamp(link.state.receipt.at)}</strong>
                  </div>
                  <div className="dc-stack">
                    <span className="nv-muted">Payer</span>
                    <code className="dc-code">{link.state.receipt.payer}</code>
                  </div>
                  <div className="dc-meta-row">
                    <span className="nv-muted">Total distributed</span>
                    <strong>
                      {formatDecimalStroops(link.state.receipt.price)}{" "}
                      {link.assetSymbol}
                    </strong>
                  </div>
                </div>
                {confirmedTxHash && (
                  <a
                    className="nv-button"
                    data-kind="outline"
                    href={getExplorerTxUrl(confirmedTxHash)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View on Stellar Expert
                  </a>
                )}
              </div>
            )}

            {link.state.status === "cancelled" && (
              <div className="dc-notice">
                <p className="nv-muted">
                  This payment link was cancelled by its creator. No payment can
                  be submitted.
                </p>
              </div>
            )}

            {link.state.status === "open" && link.window === "expired" && (
              <div className="dc-notice">
                <p className="nv-muted">
                  This payment link expired before payment. Request a new link
                  from the merchant.
                </p>
              </div>
            )}

            {pendingTxHash && link.state.status === "open" && (
              <div className="dc-notice">
                <strong>Waiting for confirmation</strong>
                <p className="nv-muted">
                  Do not submit another payment while this attempt is still
                  pending on {networkLabel}.
                </p>
                <code className="dc-code">{pendingTxHash}</code>
                <button
                  className="nv-button"
                  type="button"
                  disabled={checkingStatus}
                  onClick={handleCheckStatus}
                >
                  {checkingStatus ? "Checking status…" : "Check payment status"}
                </button>
              </div>
            )}

            {isPayable && !wallet && (
              <div className="dc-actions">
                <button
                  className="nv-button"
                  type="button"
                  disabled={connecting}
                  onClick={handleConnect}
                >
                  {connecting
                    ? "Connecting wallet…"
                    : "Connect Varial (Freighter)"}
                </button>
                <p className="dc-fine">
                  No Novo account or sign-in signature required. Connecting only
                  reads your {networkLabel} address to simulate exact fees.
                </p>
              </div>
            )}

            {isPayable && wallet && (
              <div className="dc-actions">
                <div className="dc-notice">
                  <span className="nv-label">Signing account</span>
                  <code className="dc-code">{wallet.identity.account}</code>
                  <p className="dc-fine">
                    Immediate, irreversible {networkLabel} distribution to the
                    addresses above. No funds are held by Novo.
                  </p>
                </div>
                <button
                  className="nv-button"
                  type="button"
                  disabled={preparing || submitting || !prepared}
                  onClick={handlePay}
                >
                  {submitting
                    ? "Review payment in your wallet…"
                    : preparing
                      ? "Estimating network fee…"
                      : `Pay ${formatDecimalStroops(link.currentPrice ?? link.base)} ${link.assetSymbol}`}
                </button>
                <button
                  className="nv-button"
                  data-kind="outline"
                  type="button"
                  disabled={submitting}
                  onClick={handleDisconnect}
                >
                  Disconnect wallet
                </button>
              </div>
            )}

            <hr className="dc-rule" />
            <p className="dc-fine">
              Direct settlement on {networkLabel} · Contract{" "}
              <code className="dc-code">{link.contractId}</code>
            </p>
          </>
        )}
      </main>
    </div>
  );
}
