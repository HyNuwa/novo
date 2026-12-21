"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  calculateProtectedRelease,
  calculateProtectedResolution,
  calculateSplit,
} from "@novo/domain";
import logo from "../../design/novo.svg";
import logoNight from "../../design/novo-night.svg";
import "./demo.css";

type DemoMode = "direct" | "escrow";
type DirectRole = "freelancer" | "client" | "collaborator";
type EscrowRole = "freelancer" | "client" | "collaborator" | "resolver";
type SplitPreset = "team" | "pots";
type ResolutionPreset = "partial" | "even" | "refund";

const STROOPS = 10_000_000n;
const ESCROW_FEE_BPS = 30n;
const M1_AMOUNT = 800n * STROOPS;
const M2_AMOUNT = 1_600n * STROOPS;
const ESCROW_PRINCIPAL = M1_AMOUNT + M2_AMOUNT;

const TESTNET_DIRECT_PAY_TX =
  "https://stellar.expert/explorer/testnet/tx/ce866e9a41fc7914baa30b772f9bbbc98a0f0d428934bd4e7167474477d1a2cf";
const TESTNET_RELEASE_TX =
  "https://stellar.expert/explorer/testnet/tx/32862748cd31080dc56d3e4dbf1d1d1fc14c7212dad352dd037b19f9957655ed";
const TESTNET_MULTISIG_TX =
  "https://stellar.expert/explorer/testnet/tx/8460546962b7e39f1e87f4c1483a52763b728bf5c43a59e70e346ddcc08edce8";

const STUDIO_ADDR = "GALLRZRSG5M6N3B4J7Q2W4Z7E5T3Y8U2K9P4V6X1A3B5C7D9E2F4G6H";
const COLLAB_ADDR = "GCEYK3XMP2Q8N5V7B9D4F6H8J1K3L5M7N9P2R4T6V8X1Z3B5D7F9H2J";
const TAX_POT_ADDR = "GAT2U52LK8J4H6G2F9D7S5A3Q1W9E7R5T3Y1U9I7O5P3A1S3D5F7G9H";
const GEAR_POT_ADDR = "GDMOUXYP9O7I5U3Y1T9R7E5W3Q1A9S7D5F3G1H9J7K5L3Z1X9C7V5B3";

const ESCROW_SPLIT = [
  { address: STUDIO_ADDR, bps: 7_000n },
  { address: COLLAB_ADDR, bps: 3_000n },
];

const TEAM_SPLIT = [
  { address: STUDIO_ADDR, bps: 7_000n, label: "Studio Norte" },
  { address: COLLAB_ADDR, bps: 3_000n, label: "Collaborator (Leo)" },
];

const POTS_SPLIT = [
  { address: STUDIO_ADDR, bps: 7_000n, label: "Main account" },
  { address: TAX_POT_ADDR, bps: 2_000n, label: "Tax reserve pot" },
  { address: GEAR_POT_ADDR, bps: 1_000n, label: "Gear goal pot" },
];

function formatUsdc(stroops: bigint): string {
  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const whole = abs / STROOPS;
  const frac = (abs % STROOPS)
    .toString()
    .padStart(7, "0")
    .replace(/0+$/, "")
    .padEnd(2, "0");
  return `${negative ? "-" : ""}${whole.toLocaleString("en-US")}.${frac}`;
}

function shortAddr(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-6)}`;
}

function DemoQr() {
  const cells = [
    [1, 1, 1, 0, 1, 0, 1, 1, 1],
    [1, 0, 1, 0, 0, 0, 1, 0, 1],
    [1, 1, 1, 0, 1, 0, 1, 1, 1],
    [0, 0, 0, 1, 0, 1, 0, 0, 0],
    [1, 0, 1, 1, 1, 0, 1, 0, 1],
    [0, 0, 0, 0, 1, 1, 0, 1, 0],
    [1, 1, 1, 0, 1, 0, 1, 0, 1],
    [1, 0, 1, 0, 0, 1, 0, 1, 0],
    [1, 1, 1, 0, 1, 0, 1, 1, 1],
  ];
  return (
    <div className="dm-qr-box">
      <svg
        width="108"
        height="108"
        viewBox="0 0 9 9"
        role="img"
        aria-label="Illustrative payment link QR preview"
      >
        {cells.map((row, y) =>
          row.map((on, x) =>
            on ? (
              <rect
                key={`${x}-${y}`}
                x={x}
                y={y}
                width="1"
                height="1"
                fill="#101012"
              />
            ) : null,
          ),
        )}
      </svg>
      <div className="dm-stack">
        <span className="nv-label">Shareable link</span>
        <code className="dm-code">/pay/1</code>
        <span className="dm-fine">Illustrative QR for this demo</span>
      </div>
    </div>
  );
}

export function MobileDemoClient() {
  const [mode, setMode] = useState<DemoMode>("direct");
  const [directRole, setDirectRole] = useState<DirectRole>("client");
  const [escrowRole, setEscrowRole] = useState<EscrowRole>("client");

  // Direct + Pay-to-Unlock state
  const [earlyActive, setEarlyActive] = useState(true);
  const [splitPreset, setSplitPreset] = useState<SplitPreset>("team");
  const [directPublished, setDirectPublished] = useState(true);
  const [directPaid, setDirectPaid] = useState(false);

  // Protected Escrow state
  const [escrowFunded, setEscrowFunded] = useState(false);
  const [m1Status, setM1Status] = useState<
    "locked" | "ready" | "review" | "approved" | "released"
  >("locked");
  const [m2Status, setM2Status] = useState<
    "locked" | "ready" | "disputed" | "resolved"
  >("locked");
  const [resolutionPreset, setResolutionPreset] =
    useState<ResolutionPreset>("partial");
  const [announcement, setAnnouncement] = useState("");

  const directPrice = earlyActive ? 450n * STROOPS : 500n * STROOPS;
  const activeRecipients = splitPreset === "team" ? TEAM_SPLIT : POTS_SPLIT;
  const directCredits = useMemo(
    () =>
      calculateSplit(
        directPrice,
        activeRecipients.map((r) => ({ address: r.address, bps: r.bps })),
      ),
    [directPrice, activeRecipients],
  );

  const m1Breakdown = useMemo(
    () => calculateProtectedRelease(M1_AMOUNT, ESCROW_FEE_BPS, ESCROW_SPLIT),
    [],
  );

  const resolutionGross = useMemo(() => {
    switch (resolutionPreset) {
      case "partial":
        return { clientGross: 400n * STROOPS, teamGross: 1_200n * STROOPS };
      case "even":
        return { clientGross: 800n * STROOPS, teamGross: 800n * STROOPS };
      case "refund":
        return { clientGross: M2_AMOUNT, teamGross: 0n };
    }
  }, [resolutionPreset]);

  const m2Breakdown = useMemo(
    () =>
      calculateProtectedResolution(
        M2_AMOUNT,
        resolutionGross.clientGross,
        resolutionGross.teamGross,
        ESCROW_FEE_BPS,
        ESCROW_SPLIT,
      ),
    [resolutionGross],
  );

  const escrowTotals = useMemo(() => {
    const deposited = escrowFunded ? ESCROW_PRINCIPAL : 0n;
    const released =
      (m1Status === "released" ? m1Breakdown.teamNet : 0n) +
      (m2Status === "resolved" ? m2Breakdown.teamNet : 0n);
    const returned = m2Status === "resolved" ? m2Breakdown.clientNet : 0n;
    const fees =
      (m1Status === "released" ? m1Breakdown.escrowFee : 0n) +
      (m2Status === "resolved" ? m2Breakdown.totalFee : 0n);
    const held = deposited - released - returned - fees;
    return { deposited, held, released, returned, fees };
  }, [escrowFunded, m1Status, m2Status, m1Breakdown, m2Breakdown]);

  function resetDemo() {
    setEarlyActive(true);
    setSplitPreset("team");
    setDirectPublished(true);
    setDirectPaid(false);
    setEscrowFunded(false);
    setM1Status("locked");
    setM2Status("locked");
    setResolutionPreset("partial");
    setAnnouncement("Demo reset to initial state.");
  }

  function handleFundEscrow() {
    setEscrowFunded(true);
    setM1Status("ready");
    setM2Status("ready");
    setAnnouncement("Escrow funded with 2,400.00 USDC. Milestones are ready.");
  }

  const directBadge = directPaid
    ? { label: "Paid · Unlocked", state: "success" }
    : directPublished
      ? { label: "Open · Locked", state: "held" }
      : { label: "Draft", state: "neutral" };

  const escrowBadge =
    m1Status === "released" && m2Status === "resolved"
      ? { label: "Closed", state: "success" }
      : m2Status === "disputed"
        ? { label: "Disputed", state: "error" }
        : escrowFunded
          ? { label: "Held in escrow", state: "held" }
          : { label: "Awaiting deposit", state: "neutral" };

  const frameSurface =
    mode === "escrow" ? "night" : directRole === "client" ? "ice" : "white";

  return (
    <div className="dm-root dots">
      <div className="dm-sr-only" aria-live="polite" role="status">
        {announcement}
      </div>

      <header className="dm-topbar">
        <Link className="dm-brand" href="/" aria-label="Novo home">
          <Image src={logo} alt="Novo" width={114} height={34} unoptimized />
        </Link>
        <div className="dm-nav-actions">
          <Link className="nv-button" data-kind="outline" href="/workspace">
            Open workspace
          </Link>
          <button
            className="nv-button"
            data-kind="outline"
            type="button"
            onClick={resetDemo}
          >
            Reset demo
          </button>
        </div>
      </header>

      <main className="dm-layout">
        <section className="dm-controls" data-surface="white">
          <span className="nv-label">Judge sandbox · No wallet needed</span>
          <h1 className="nv-title">Try Novo on a 390 px mobile screen</h1>
          <p className="dm-fine">
            Interactive simulation using Novo&apos;s real domain math and
            Pay-to-Unlock rules. Linked transactions point to real Stellar
            Testnet proofs.
          </p>

          <div className="dm-stack">
            <span className="nv-label">01 / Payment mode</span>
            <div className="dm-seg" role="group" aria-label="Payment mode">
              <button
                className="nv-button"
                type="button"
                data-kind={mode === "direct" ? undefined : "outline"}
                aria-pressed={mode === "direct"}
                onClick={() => setMode("direct")}
              >
                Direct + Unlock
              </button>
              <button
                className="nv-button"
                type="button"
                data-kind={mode === "escrow" ? undefined : "outline"}
                aria-pressed={mode === "escrow"}
                onClick={() => setMode("escrow")}
              >
                Protected Escrow
              </button>
            </div>
          </div>

          <div className="dm-stack">
            <span className="nv-label">02 / Switch role</span>
            {mode === "direct" ? (
              <div className="dm-roles" role="group" aria-label="Direct role">
                {(["freelancer", "client", "collaborator"] as const).map(
                  (role) => (
                    <button
                      key={role}
                      className="nv-button"
                      type="button"
                      data-kind={directRole === role ? undefined : "outline"}
                      aria-pressed={directRole === role}
                      onClick={() => setDirectRole(role)}
                    >
                      {role.charAt(0).toUpperCase() + role.slice(1)}
                    </button>
                  ),
                )}
              </div>
            ) : (
              <div className="dm-roles" role="group" aria-label="Escrow role">
                {(
                  ["freelancer", "client", "collaborator", "resolver"] as const
                ).map((role) => (
                  <button
                    key={role}
                    className="nv-button"
                    type="button"
                    data-kind={escrowRole === role ? undefined : "outline"}
                    aria-pressed={escrowRole === role}
                    onClick={() => setEscrowRole(role)}
                  >
                    {role === "resolver"
                      ? "Resolver (2-of-3)"
                      : role.charAt(0).toUpperCase() + role.slice(1)}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="dm-proofs">
            <span className="nv-label">Verified Testnet proofs</span>
            <a
              className="dm-proof-link"
              href={TESTNET_DIRECT_PAY_TX}
              target="_blank"
              rel="noopener noreferrer"
            >
              Direct split pay tx (ce866e9a…)
            </a>
            <a
              className="dm-proof-link"
              href={TESTNET_RELEASE_TX}
              target="_blank"
              rel="noopener noreferrer"
            >
              Milestone release tx (32862748…)
            </a>
            <a
              className="dm-proof-link"
              href={TESTNET_MULTISIG_TX}
              target="_blank"
              rel="noopener noreferrer"
            >
              2-of-3 multisig resolve tx (84605469…)
            </a>
          </div>
        </section>

        <section
          className="dm-phone"
          data-surface={frameSurface}
          aria-label="Mobile app preview"
        >
          <div className="dm-phone-bar">
            <span className="nv-label">Mobile · 390 px</span>
            <span
              className="nv-status"
              data-state={
                mode === "direct" ? directBadge.state : escrowBadge.state
              }
            >
              {mode === "direct" ? directBadge.label : escrowBadge.label}
            </span>
          </div>

          <div className="dm-phone-body">
            <div className="dm-row">
              <Image
                src={mode === "escrow" ? logoNight : logo}
                alt="Novo"
                width={94}
                height={28}
                unoptimized
              />
              <span className="nv-label">
                {mode === "direct" ? directRole : escrowRole}
              </span>
            </div>

            {mode === "direct" && directRole === "freelancer" && (
              <div className="dm-card" data-surface="white">
                <span className="nv-label">Studio workspace</span>
                <h2 className="nv-title">Brand Sprint</h2>
                <div className="nv-money">{formatUsdc(directPrice)} USDC</div>

                <label className="dm-toggle">
                  <input
                    type="checkbox"
                    checked={earlyActive}
                    disabled={directPaid}
                    onChange={(e) => setEarlyActive(e.target.checked)}
                  />
                  <span>Early-bird window (450 vs 500 USDC)</span>
                </label>

                <div className="dm-stack">
                  <span className="nv-label">Split preset</span>
                  <div className="dm-seg">
                    <button
                      className="nv-button"
                      type="button"
                      data-kind={splitPreset === "team" ? undefined : "outline"}
                      disabled={directPaid}
                      onClick={() => setSplitPreset("team")}
                    >
                      Team (70/30)
                    </button>
                    <button
                      className="nv-button"
                      type="button"
                      data-kind={splitPreset === "pots" ? undefined : "outline"}
                      disabled={directPaid}
                      onClick={() => setSplitPreset("pots")}
                    >
                      My Pots (70/20/10)
                    </button>
                  </div>
                </div>

                <ul className="dm-list">
                  {activeRecipients.map((r, i) => (
                    <li key={r.address}>
                      <div className="dm-row">
                        <span>{r.label}</span>
                        <strong>
                          {formatUsdc(directCredits[i]?.amount ?? 0n)} USDC
                        </strong>
                      </div>
                      <code className="dm-code nv-muted">
                        {shortAddr(r.address)}
                      </code>
                    </li>
                  ))}
                </ul>

                <div className="dm-vault">
                  <div className="dm-row">
                    <span className="nv-label">Pay-to-unlock vault</span>
                    <span
                      className="nv-status"
                      data-state={directPaid ? "success" : "held"}
                    >
                      {directPaid ? "Delivered" : "Locked"}
                    </span>
                  </div>
                  <p className="dm-fine">
                    Figma Brand Kit + 18 SVG exports stay hidden on the server
                    until Stellar confirms payment.
                  </p>
                </div>

                {!directPublished ? (
                  <button
                    className="nv-button"
                    type="button"
                    onClick={() => {
                      setDirectPublished(true);
                      setAnnouncement("Payment link #1 published.");
                    }}
                  >
                    Publish payment link
                  </button>
                ) : (
                  <>
                    <DemoQr />
                    <button
                      className="nv-button"
                      type="button"
                      onClick={() => setDirectRole("client")}
                    >
                      Open Client view
                    </button>
                  </>
                )}
              </div>
            )}

            {mode === "direct" && directRole === "client" && (
              <div className="dm-card" data-surface="white">
                <div className="dm-row">
                  <div className="dm-stack">
                    <strong>Studio Norte</strong>
                    <span className="dm-fine">Brand Sprint · Link #1</span>
                  </div>
                  <span
                    className="nv-status"
                    data-state={directPaid ? "success" : "held"}
                  >
                    {directPaid ? "Paid" : "Open"}
                  </span>
                </div>

                <hr className="dm-rule" />

                <div className="dm-stack">
                  <span className="nv-label">
                    {directPaid ? "Total paid" : "Amount due now"}
                  </span>
                  <div className="nv-money">{formatUsdc(directPrice)} USDC</div>
                  {earlyActive && (
                    <span className="nv-status" data-state="success">
                      Early-bird price active · Save 50.00 USDC
                    </span>
                  )}
                </div>

                <details className="dm-details">
                  <summary>Payment destinations (no internal names)</summary>
                  <ul className="dm-list">
                    {activeRecipients.map((r, i) => (
                      <li key={r.address}>
                        <div className="dm-row">
                          <span>{Number(r.bps) / 100}%</span>
                          <strong>
                            {formatUsdc(directCredits[i]?.amount ?? 0n)} USDC
                          </strong>
                        </div>
                        <code className="dm-code nv-muted">
                          {shortAddr(r.address)}
                        </code>
                      </li>
                    ))}
                  </ul>
                </details>

                {!directPaid ? (
                  <div className="dm-vault">
                    <div className="dm-row">
                      <span className="nv-label">Deliverable vault</span>
                      <span className="nv-status" data-state="held">
                        Locked until paid
                      </span>
                    </div>
                    <div className="dm-vault-preview">
                      <span className="dm-stamp">PREVIEW · UNPAID</span>
                      <p>Figma Brand Kit + 18 SVG exports</p>
                    </div>
                    <p className="dm-fine">
                      The final file link stays on the server until Stellar
                      confirms this USDC payment.
                    </p>
                  </div>
                ) : (
                  <div className="dm-vault" data-unlocked="true">
                    <div className="dm-row">
                      <span className="nv-label">Deliverable vault</span>
                      <span className="nv-status" data-state="success">
                        Unlocked
                      </span>
                    </div>
                    <p>
                      Payment verified on Stellar. Commercial license and source
                      files are ready.
                    </p>
                    <a
                      className="nv-button"
                      href={TESTNET_DIRECT_PAY_TX}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open unlocked file (proof)
                    </a>
                  </div>
                )}

                {!directPaid ? (
                  <button
                    className="nv-button"
                    type="button"
                    onClick={() => {
                      setDirectPaid(true);
                      setAnnouncement(
                        `Simulated ${formatUsdc(directPrice)} USDC payment. Final deliverable unlocked.`,
                      );
                    }}
                  >
                    Pay {formatUsdc(directPrice)} USDC (Simulate)
                  </button>
                ) : (
                  <a
                    className="nv-button"
                    data-kind="outline"
                    href={TESTNET_DIRECT_PAY_TX}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View real Testnet tx
                  </a>
                )}
              </div>
            )}

            {mode === "direct" && directRole === "collaborator" && (
              <div className="dm-card" data-surface="white">
                <span className="nv-label">
                  {splitPreset === "team"
                    ? "Collaborator share"
                    : "Tax reserve pot"}
                </span>
                <div className="nv-money">
                  {formatUsdc(directCredits[1]?.amount ?? 0n)} USDC
                </div>
                <span
                  className="nv-status"
                  data-state={directPaid ? "success" : "neutral"}
                >
                  {directPaid ? "Settled atomically" : "Waiting for payment"}
                </span>
                <p className="dm-fine">
                  Destination:{" "}
                  <code className="dm-code">
                    {shortAddr(activeRecipients[1]?.address ?? COLLAB_ADDR)}
                  </code>
                </p>
                <p className="dm-fine">
                  {directPaid
                    ? "Paid in the exact same Stellar transaction as the main recipient — zero manual forwarding."
                    : "Switch to Client view and simulate payment to see this share settle automatically."}
                </p>
                {!directPaid && (
                  <button
                    className="nv-button"
                    type="button"
                    onClick={() => setDirectRole("client")}
                  >
                    Go to Client view
                  </button>
                )}
              </div>
            )}

            {mode === "escrow" && (
              <div className="dm-stack">
                <div className="dm-card" data-surface="night">
                  <div className="dm-stack">
                    <span className="nv-label">Website Redesign</span>
                    <div className="nv-money">2,400.00 USDC</div>
                  </div>
                  <div className="dm-totals">
                    <div className="dm-row">
                      <span className="nv-muted">Deposited</span>
                      <strong>{formatUsdc(escrowTotals.deposited)} USDC</strong>
                    </div>
                    <div className="dm-row">
                      <span className="nv-muted">Held</span>
                      <strong>{formatUsdc(escrowTotals.held)} USDC</strong>
                    </div>
                    <div className="dm-row">
                      <span className="nv-muted">Released net</span>
                      <strong>{formatUsdc(escrowTotals.released)} USDC</strong>
                    </div>
                    <div className="dm-row">
                      <span className="nv-muted">Returned net</span>
                      <strong>{formatUsdc(escrowTotals.returned)} USDC</strong>
                    </div>
                    <div className="dm-row">
                      <span className="nv-muted">Escrow fee (0.3%)</span>
                      <strong>{formatUsdc(escrowTotals.fees)} USDC</strong>
                    </div>
                  </div>

                  {!escrowFunded && escrowRole === "client" && (
                    <button
                      className="nv-button"
                      type="button"
                      onClick={handleFundEscrow}
                    >
                      Fund 2,400.00 USDC (Simulate)
                    </button>
                  )}
                  {!escrowFunded && escrowRole !== "client" && (
                    <button
                      className="nv-button"
                      data-kind="outline"
                      type="button"
                      onClick={() => setEscrowRole("client")}
                    >
                      Switch to Client to fund
                    </button>
                  )}
                </div>

                {/* Milestone 1 */}
                <div className="dm-card" data-surface="night">
                  <div className="dm-row">
                    <strong>01 · Wireframes</strong>
                    <span
                      className="nv-status"
                      data-state={
                        m1Status === "released"
                          ? "success"
                          : m1Status === "approved" || m1Status === "review"
                            ? "pending"
                            : "neutral"
                      }
                    >
                      {m1Status}
                    </span>
                  </div>
                  <div className="dm-row">
                    <span className="nv-muted">Amount</span>
                    <strong>800.00 USDC</strong>
                  </div>

                  {m1Status !== "locked" && m1Status !== "ready" && (
                    <div
                      className="dm-vault"
                      data-unlocked={
                        m1Status === "released" ? "true" : undefined
                      }
                    >
                      <div className="dm-row">
                        <span className="nv-label">Milestone file</span>
                        <span
                          className="nv-status"
                          data-state={
                            m1Status === "released" ? "success" : "held"
                          }
                        >
                          {m1Status === "released"
                            ? "Unlocked"
                            : "Locked until release"}
                        </span>
                      </div>
                      <p className="dm-fine">
                        {m1Status === "released"
                          ? `Split settled: ${formatUsdc(m1Breakdown.credits[0]?.amount ?? 0n)} Studio + ${formatUsdc(m1Breakdown.credits[1]?.amount ?? 0n)} Collaborator (${formatUsdc(m1Breakdown.escrowFee)} fee).`
                          : m1Status === "approved"
                            ? "Approved — funds remain held and the final file stays locked until release."
                            : "168h review window active. No automatic payout on timeout."}
                      </p>
                      {m1Status === "released" && (
                        <a
                          className="nv-button"
                          href={TESTNET_RELEASE_TX}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          View real release tx
                        </a>
                      )}
                    </div>
                  )}

                  {m1Status === "ready" && escrowRole === "freelancer" && (
                    <button
                      className="nv-button"
                      type="button"
                      onClick={() => {
                        setM1Status("review");
                        setAnnouncement(
                          "Milestone 1 submitted with locked deliverable.",
                        );
                      }}
                    >
                      Submit deliverable + lock file
                    </button>
                  )}
                  {m1Status === "review" && escrowRole === "client" && (
                    <button
                      className="nv-button"
                      type="button"
                      onClick={() => {
                        setM1Status("approved");
                        setAnnouncement(
                          "Milestone 1 approved. Funds remain held until release.",
                        );
                      }}
                    >
                      Approve Milestone 1
                    </button>
                  )}
                  {m1Status === "approved" && escrowRole === "client" && (
                    <button
                      className="nv-button"
                      type="button"
                      onClick={() => {
                        setM1Status("released");
                        setAnnouncement(
                          "Milestone 1 released and final file unlocked.",
                        );
                      }}
                    >
                      Release 800.00 USDC
                    </button>
                  )}
                </div>

                {/* Milestone 2 */}
                <div className="dm-card" data-surface="night">
                  <div className="dm-row">
                    <strong>02 · Visual Design</strong>
                    <span
                      className="nv-status"
                      data-state={
                        m2Status === "resolved"
                          ? "success"
                          : m2Status === "disputed"
                            ? "error"
                            : "neutral"
                      }
                    >
                      {m2Status}
                    </span>
                  </div>
                  <div className="dm-row">
                    <span className="nv-muted">Amount</span>
                    <strong>1,600.00 USDC</strong>
                  </div>

                  {m2Status === "ready" &&
                    (escrowRole === "freelancer" ||
                      escrowRole === "client") && (
                      <button
                        className="nv-button"
                        data-kind="outline"
                        type="button"
                        onClick={() => {
                          setM2Status("disputed");
                          setAnnouncement(
                            "Milestone 2 disputed. Resolver can now act.",
                          );
                        }}
                      >
                        Open dispute
                      </button>
                    )}

                  {m2Status === "disputed" && escrowRole !== "resolver" && (
                    <button
                      className="nv-button"
                      type="button"
                      onClick={() => setEscrowRole("resolver")}
                    >
                      Switch to Resolver (2-of-3)
                    </button>
                  )}

                  {m2Status === "disputed" && escrowRole === "resolver" && (
                    <div className="dm-stack">
                      <span className="nv-label">Proposed split (gross)</span>
                      <div className="dm-roles">
                        {(
                          [
                            ["partial", "400 / 1,200"],
                            ["even", "800 / 800"],
                            ["refund", "1,600 refund"],
                          ] as const
                        ).map(([key, label]) => (
                          <button
                            key={key}
                            className="nv-button"
                            type="button"
                            data-kind={
                              resolutionPreset === key ? undefined : "outline"
                            }
                            onClick={() => setResolutionPreset(key)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <p className="dm-fine">
                        Net: {formatUsdc(m2Breakdown.clientNet)} USDC client ·{" "}
                        {formatUsdc(m2Breakdown.teamNet)} USDC team ·{" "}
                        {formatUsdc(m2Breakdown.totalFee)} fee.
                      </p>
                      <button
                        className="nv-button"
                        type="button"
                        onClick={() => {
                          setM2Status("resolved");
                          setAnnouncement(
                            "Milestone 2 resolved by 2-of-3 multisig.",
                          );
                        }}
                      >
                        Co-sign &amp; resolve (2-of-3)
                      </button>
                    </div>
                  )}

                  {m2Status === "resolved" && (
                    <div className="dm-stack">
                      <p className="dm-fine">
                        Resolved: {formatUsdc(m2Breakdown.clientNet)} USDC
                        returned · {formatUsdc(m2Breakdown.teamNet)} USDC to
                        team.
                      </p>
                      <a
                        className="nv-button"
                        data-kind="outline"
                        href={TESTNET_MULTISIG_TX}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        View 2-of-3 multisig tx
                      </a>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
