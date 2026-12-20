"use client";

import { useState, useRef, type ReactNode } from "react";

export function Popup({
  title,
  label,
  children,
  style = "pixel",
}: {
  title: string;
  label: string;
  children: ReactNode;
  style?: "text" | "pixel" | "pill";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className={style === "text" ? "plain" : "nv-button"}
        data-shape={style}
        onClick={() => ref.current?.showModal()}
      >
        {label}
      </button>
      <dialog
        ref={ref}
        data-lenis-prevent=""
        aria-label={title}
        data-surface="white"
      >
        <form method="dialog" className="line">
          <h3>{title}</h3>
          <button className="plain close" aria-label="Close">
            <i className="hn hn-times" aria-hidden="true" />
          </button>
        </form>
        {children}
      </dialog>
    </>
  );
}

export function Start({
  label,
  pill = false,
}: {
  label: string;
  pill?: boolean;
}) {
  const [preview, setPreview] = useState<{ name: string; amount: string }>();
  return (
    <Popup
      label={label}
      style={pill ? "pill" : "pixel"}
      title="Payment link preview"
    >
      <p className="nv-muted">
        Local demo only. No link is published and no funds move.
      </p>
      {preview ? (
        <div className="stack">
          <strong>{preview.name}</strong>
          <div className="nv-money">{preview.amount} USDC</div>
          <p>Stellar Testnet · Direct payment</p>
          <button className="nv-button" onClick={() => setPreview(undefined)}>
            Edit details
          </button>
        </div>
      ) : null}
      <form
        hidden={!!preview}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setPreview({
            name: String(data.get("project")).trim(),
            amount: Number(data.get("amount")).toFixed(2),
          });
        }}
      >
        <div className="stack">
          <label>
            Project
            <input
              className="nv-field"
              required
              pattern=".*\S.*"
              maxLength={60}
              name="project"
              defaultValue="Brand Sprint"
            />
          </label>
          <label>
            Amount in USDC
            <input
              className="nv-field"
              type="number"
              required
              min="0.01"
              max="99999999"
              step="0.01"
              name="amount"
              defaultValue="500.00"
            />
          </label>
          <button className="nv-button" data-shape="pixel">
            Preview checkout
          </button>
        </div>
      </form>
    </Popup>
  );
}

export function Allocation({ discount }: { discount?: boolean }) {
  return (
    <div className="allocation" aria-live="polite">
      <span>
        Ana 70%
        {discount !== undefined && (
          <b key={String(discount)}>{discount ? "315" : "350"} USDC</b>
        )}
      </span>
      <span>
        Leo 30%
        {discount !== undefined && (
          <b key={String(discount)}>{discount ? "135" : "150"} USDC</b>
        )}
      </span>
    </div>
  );
}

export function Rules() {
  const [discount, setDiscount] = useState(true);
  return (
    <div className="card rules" data-surface="white" id="teams">
      <h3>Payment Rule Builder</h3>
      <div className="nv-money" aria-live="polite">
        <b key={String(discount)}>{discount ? "450" : "500"}.00</b> USDC
      </div>
      <label className="nv-switch">
        <input
          type="checkbox"
          role="switch"
          checked={discount}
          onChange={(event) => setDiscount(event.target.checked)}
        />{" "}
        Early-bird discount: save 50 USDC
      </label>
      <p>
        <i className="hn hn-calendar-alt" aria-hidden="true" /> Due date: Jan
        15, 2027
      </p>
      <Allocation discount={discount} />
      <small>Automatic payout on confirmation</small>
    </div>
  );
}
