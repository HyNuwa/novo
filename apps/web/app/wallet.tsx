"use client";

import { useEffect, useRef, useState } from "react";
import type { connect, login } from "../lib/wallet-login";

type Wallet = Awaited<ReturnType<typeof connect>>;
type Session = Awaited<ReturnType<typeof login>>;
type View =
  | { step: "connect"; message?: string }
  | { step: "busy"; message: string }
  | { step: "sign"; wallet: Wallet }
  | { step: "workspace"; wallet: Wallet; session: Session };

async function logout() {
  const res = await fetch("/api/auth/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
    keepalive: true,
    redirect: "error",
  });
  if (!res.ok) throw new Error("Logout failed");
}

export function Launch() {
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef<AbortController | null>(null);
  const pending = useRef(Promise.resolve());
  const [view, setView] = useState<View>({ step: "connect" });
  const [warning, setWarning] = useState("");
  const signer = process.env.NEXT_PUBLIC_NOVO_AUTH_SIGNER;

  function end(message = "") {
    const current = attempt.current;
    if (!current) return;
    current.abort();
    attempt.current = null;
    setView({ step: "connect", message });
    pending.current = pending.current.then(logout).then(
      () => setWarning(""),
      () =>
        setWarning(
          "Could not confirm sign-out. Reconnect to retry before leaving this browser.",
        ),
    );
  }

  function begin() {
    const control = new AbortController();
    attempt.current = control;
    setView({ step: "busy", message: "Waiting for wallet access…" });
    pending.current = pending.current.then(async () => {
      try {
        await logout();
        setWarning("");
        const { connect } = await import("../lib/wallet-login");
        if (control.signal.aborted) return;
        const wallet = await connect(control.signal);
        if (!control.signal.aborted) setView({ step: "sign", wallet });
      } catch (error) {
        if (!control.signal.aborted) {
          const reason = error instanceof Error ? error.message : "";
          end(
            reason.startsWith("Switch your wallet") ||
              reason.startsWith("Install or unlock")
              ? reason
              : "Could not connect. Check the wallet and local sign-in service.",
          );
        }
      }
    });
  }

  function sign(wallet: Wallet) {
    const signal = attempt.current?.signal;
    if (!signal || !signer) return;
    setView({
      step: "busy",
      message: "Review the sign-in request in your wallet…",
    });
    pending.current = pending.current.then(async () => {
      try {
        const { login } = await import("../lib/wallet-login");
        const session = await login(
          wallet,
          wallet.identity,
          signer,
          location.hostname,
          undefined,
          signal,
        );
        if (!signal.aborted) setView({ step: "workspace", wallet, session });
      } catch {
        if (!signal.aborted)
          end(
            "Sign-in cancelled or verification failed. No payment was submitted.",
          );
      }
    });
  }

  useEffect(() => {
    const leave = () => {
      dialog.current?.close();
      end();
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      end();
    };
  }, []);

  useEffect(() => {
    if (view.step !== "workspace") return;
    const { session } = view;
    let running = false,
      stopped = false;
    async function check() {
      if (running || stopped) return;
      running = true;
      const timeout = setTimeout(() => {
        if (!stopped) end("Session check timed out. Sign in again.");
      }, 8000);
      try {
        await session.check();
      } catch {
        if (!stopped) end("Session ended or wallet changed. Sign in again.");
      } finally {
        clearTimeout(timeout);
        running = false;
      }
    }
    const timer = setInterval(check, 2500);
    window.addEventListener("focus", check);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [view]);

  return (
    <>
      <button
        className="nv-button"
        data-shape="pixel"
        onClick={() => dialog.current?.showModal()}
      >
        Launch App
      </button>
      <dialog
        ref={dialog}
        aria-label="Novo workspace"
        data-lenis-prevent=""
        data-surface="white"
        onClose={() => end()}
      >
        <div className="line">
          <span className="nv-label">Novo / Stellar Testnet</span>
          <button
            aria-label="Close and sign out"
            className="plain close"
            onClick={() => dialog.current?.close()}
          >
            <i className="hn hn-times" aria-hidden="true" />
          </button>
        </div>
        <div role="status" className="stack">
          {warning && <strong>{warning}</strong>}
          {view.step === "connect" && (
            <>
              <h2 className="nv-title">Sign in to Novo</h2>
              {view.message && <strong>{view.message}</strong>}
              <div>
                Connect your desktop wallet, then sign a one-time message to
                open your workspace. No payment or network fee.
              </div>
              {signer ? (
                <button
                  className="nv-button"
                  data-shape="pixel"
                  onClick={begin}
                >
                  Connect Varial (Freighter)
                </button>
              ) : (
                <strong>
                  Testnet sign-in is not configured on this server.
                </strong>
              )}
            </>
          )}
          {view.step === "busy" && view.message}
          {view.step === "sign" && (
            <>
              <h2 className="nv-title">Confirm your account</h2>
              <code>{view.wallet.identity.account}</code>
              <div>
                Sign a SEP-10 challenge for {location.hostname}. This proves
                account control only. No transaction will be submitted.
              </div>
              <button
                className="nv-button"
                data-shape="pixel"
                onClick={() => sign(view.wallet)}
              >
                Sign in on Testnet
              </button>
            </>
          )}
          {view.step === "workspace" && (
            <>
              <h2 className="nv-title">Your workspace</h2>
              <strong>Verified Testnet account</strong>
              <code>{view.wallet.identity.account}</code>
              <div>
                Workspace ID
                <br />
                <code>{view.session.id}</code>
              </div>
              <div className="nv-muted">Closing this window signs you out.</div>
              <a className="nv-button" href="/workspace">
                Open direct links workspace
              </a>
              <button
                className="nv-button"
                data-shape="pixel"
                onClick={() => end("Workspace closed.")}
              >
                Sign out
              </button>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
