import Image from "next/image";
import printer from "../../../assets/aba0b6e5-01ab-49c2-95bd-1ce4bfb5836e.webp";
import register from "../../../assets/23fed178-1517-408d-9511-f4341245e6c0.webp";
import lock from "../../../assets/96695321-4d6d-49be-a200-c1f83532bb2f.webp";
import logo from "../design/novo.svg";
import receipt from "../design/receipt.svg";
import { Allocation, Popup, Rules, Start } from "./demo";
import { Motion } from "./motion";
import { Launch } from "./wallet";

const features = [
  ["Early-bird pricing", "Reward clients who pay before the deadline."],
  [
    "Automatic revenue splits",
    "Distribute funds across collaborators instantly.",
  ],
  ["Verifiable receipts", "Share clear proof of every completed payment."],
];

function Pricing() {
  return (
    <Popup label="Pricing" style="text" title="Stellar Testnet pilot">
      <p>
        Novo charges no platform fee during the pilot. Network fees are paid by
        the transaction source. Provider and arbitration fees are separate.
      </p>
    </Popup>
  );
}

function Brand() {
  return (
    <a href="#top" aria-label="Novo home">
      <Image
        className="brand"
        src={logo}
        alt="Novo"
        width={134}
        height={40}
        unoptimized
      />
    </a>
  );
}

function Intro({
  label,
  title,
  accent,
}: {
  label: string;
  title: string;
  accent: string;
}) {
  return (
    <>
      <span className="marker">{label}</span>
      <h2 className="nv-heading">
        <span>{title}</span>
        <em className="nv-italic">{accent}</em>
      </h2>
    </>
  );
}

// The crops share one WebP so the moving parts stay registered at every size.
function Machine({ kind }: { kind: "printer" | "lock" }) {
  const src = kind === "printer" ? printer : lock;
  return (
    <div className="art" aria-hidden="true">
      <div className={`machine ${kind}`}>
        <Image src={src} alt="" preload={kind === "printer"} unoptimized />
        <div className="mechanism">
          {["housing", "moving-part", "left-trail", "right-trail"].map(
            (part) => (
              <Image
                key={part}
                className={part}
                src={src}
                alt=""
                loading="eager"
                unoptimized
              />
            ),
          )}
        </div>
      </div>
    </div>
  );
}

function Hero() {
  return (
    <section className="dots hero">
      <div className="masthead">
        <span className="marker">Built on Stellar · USDC</span>
        <h1 className="nv-display">
          <span>Get paid</span>
          <em className="nv-italic">on your terms.</em>
        </h1>
        <p className="lead">
          Programmable payment links and smart escrow for freelancers, agencies,
          and creative teams.
        </p>
        <div className="actions">
          <Start label="Create payment link" />
          <a
            className="nv-button"
            data-kind="outline"
            data-shape="pixel"
            href="#direct"
          >
            View live demo
          </a>
        </div>
      </div>
      <div className="frame">
        <Machine kind="printer" />
        <div className="summary" data-surface="white">
          <div className="line">
            <h3>Brand Sprint</h3>
            <span className="nv-status" data-state="success">
              Active
            </span>
          </div>
          <div className="nv-money">500.00 USDC</div>
          <p className="nv-muted">Early payment: 450.00 USDC</p>
          <Allocation />
        </div>
      </div>
    </section>
  );
}

function Direct() {
  return (
    <section className="dots" id="direct">
      <Intro
        label="01 / Direct payment"
        title="One link. Custom rules."
        accent="Instant splits."
      />
      <div className="frame wide">
        <div className="inset">
          <Rules />
        </div>
        <div className="features">
          {features.map(([heading, description], i) => (
            <div key={heading}>
              <i className="hn hn-arrow-right" aria-hidden="true" />
              <div>
                <h3>
                  <span className="nv-muted">0{i + 1}</span> {heading}
                </h3>
                <p className="nv-muted">{description}</p>
              </div>
            </div>
          ))}
          <Image src={register} alt="" unoptimized />
        </div>
      </div>
    </section>
  );
}

function Escrow() {
  return (
    <section id="escrow" data-surface="night" className="dots">
      <Intro
        label="02 / Protected payment"
        title="Escrow that protects"
        accent="both sides."
      />
      <p className="lead nv-muted">
        Lock project funds until deliverables are approved, then release payouts
        by milestone.
      </p>
      <div className="frame">
        <Machine kind="lock" />
        <div className="inset">
          <div className="card escrow">
            <div className="line">
              <h3>Website Redesign</h3>
              <span className="protected">
                <i className="hn hn-lock" aria-hidden="true" /> Protected in
                Escrow
              </span>
            </div>
            <div className="nv-money">2,400.00 USDC</div>
            <div className="milestones">
              {["Wireframes", "Visual Design", "Development"].map((name, i) => (
                <div className="line" key={name}>
                  <span>
                    <span className="nv-muted">0{i + 1}</span>  {name} · 800
                    USDC
                  </span>
                  <span className="state">
                    {["Released", "In Review", "Locked"][i]}
                  </span>
                </div>
              ))}
            </div>
            <Popup label="Review delivery" title="Visual Design · 800 USDC">
              <p>
                The client reviews the visual design before approving it.
                Approval and release are separate steps.
              </p>
              <p className="nv-muted">
                Example only. No funds will be released.
              </p>
            </Popup>
          </div>
        </div>
      </div>
    </section>
  );
}

function Checkout() {
  return (
    <section data-surface="ice" id="checkout">
      <Intro
        label="03 / Frictionless checkout"
        title="Feels like an invoice."
        accent="Built for WhatsApp links."
      />
      <div className="checkout">
        <article data-surface="white">
          <div className="line">
            <h3>Studio Norte</h3>
            <small>Checkout preview</small>
          </div>
          <div className="nv-money">450.00 USDC</div>
          <span className="nv-status" data-state="success">
            Early-bird · Save 50 USDC
          </span>
          <div className="terms">
            <p className="line">
              Project <strong>Brand Sprint</strong>
            </p>
            <p className="line">
              Expires in <strong>48 hours</strong>
            </p>
          </div>
          <Popup label="Review payment" title="Studio Norte · Brand Sprint">
            <p>
              450.00 USDC on Stellar Testnet. The early payment discount saves
              you 50 USDC.
            </p>
            <p className="nv-muted">
              Preview only. No wallet connection or transfer.
            </p>
          </Popup>
        </article>
        <div className="phone" data-surface="white">
          <Image src={logo} width={86} height={26} alt="Novo" unoptimized />
          <p>Studio Norte</p>
          <strong className="nv-money">450.00 USDC</strong>
          <span className="nv-status" data-state="success">
            Ready to pay
          </span>
          <p className="nv-muted">Verify terms before confirming.</p>
          <Start label="Try your own link" />
        </div>
      </div>
    </section>
  );
}

export default function Page() {
  return (
    <div className="landing" id="top">
      <Motion />
      <header>
        <Brand />
        <nav>
          <a href="#direct">Direct Pay</a>
          <a href="#escrow">Escrow</a>
          <a href="#teams">Teams</a>
          <Pricing />
        </nav>
        <Launch />
      </header>
      <main>
        <Hero />
        <Direct />
        <Escrow />
        <Checkout />
        <section className="cta" data-surface="signal">
          <div>
            <h2 className="nv-heading">
              <span>Ready to get</span>
              <span>paid on your terms?</span>
            </h2>
            <div className="actions">
              <Start label="Start for free" pill />
              <a
                className="nv-button"
                data-kind="outline"
                data-shape="pill"
                href="#checkout"
              >
                Explore checkout
              </a>
            </div>
          </div>
          <div className="pass">
            <Image
              className="ticket"
              src={receipt}
              alt=""
              width={380}
              height={280}
              unoptimized
            />
          </div>
        </section>
      </main>
      <footer data-surface="night">
        <div>
          <Brand />
          <p className="nv-muted">Get paid on your terms.</p>
        </div>
        <div>
          <h3>Product</h3>
          <a href="#direct">Direct Pay</a>
          <a href="#escrow">Protected Escrow</a>
          <a href="#teams">Teams</a>
          <Pricing />
        </div>
        <div>
          <h3>Resources</h3>
          <a href="#checkout">Checkout demo</a>
          <a href="https://stellar.org/">Stellar Network</a>
        </div>
        <div className="line nv-muted">
          <span>Built on Stellar · USDC payments</span>
          <span>© 2026 Novo</span>
        </div>
      </footer>
    </div>
  );
}
