import type {
  DirectCheckoutStore,
  PaymentAttemptRecord,
  PublicLinkMetadata,
  UnlockedDelivery,
} from "@novo/database";
import { StrKey } from "@stellar/stellar-sdk";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  SettlementError,
  getActiveDirectPin,
  preparePay,
  readDirectLink,
  reconcileTransaction,
  submitTransaction,
  verifySignedPayEnvelope,
  type DirectLinkView,
  type SettlementRpc,
} from "./direct-settlement";

const LINK_ID_PATTERN = /^[1-9]\d{0,18}$/;
const TX_HASH_PATTERN = /^[0-9a-f]{64}$/;
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;

const prepareBodySchema = z
  .object({
    payer: z.string().length(56),
    authorizedPrice: z.string().regex(POSITIVE_INT_PATTERN),
  })
  .strict();

const submitBodySchema = z
  .object({
    payer: z.string().length(56),
    authorizedPrice: z.string().regex(POSITIVE_INT_PATTERN),
    signedXdr: z.string().min(1).max(16384),
  })
  .strict();

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function parseLinkId(raw: string): bigint {
  if (!LINK_ID_PATTERN.test(raw)) {
    throw new SettlementError("INVALID_TERMS", "Invalid payment link ID");
  }
  return BigInt(raw);
}

function serializeAttempt(attempt: PaymentAttemptRecord) {
  const result: {
    txHash: string;
    payer: string;
    authorizedPrice: string;
    status: PaymentAttemptRecord["status"];
    ledger?: number;
  } = {
    txHash: attempt.txHash,
    payer: attempt.payer,
    authorizedPrice: attempt.authorizedPrice,
    status: attempt.status,
  };
  if (attempt.ledger !== undefined) {
    result.ledger = Number(attempt.ledger);
  }
  return result;
}

function serializeLink(
  view: DirectLinkView,
  meta: PublicLinkMetadata | undefined,
  latestAttempt: PaymentAttemptRecord | undefined,
  unlocked?: UnlockedDelivery,
) {
  const state =
    view.state.status === "paid"
      ? {
          status: "paid" as const,
          receipt: {
            payer: view.state.receipt.payer,
            price: view.state.receipt.price.toString(),
            at: view.state.receipt.at.toString(),
            credits: view.state.receipt.credits.map((c) => ({
              address: c.address,
              amount: c.amount.toString(),
            })),
          },
        }
      : view.state;

  const payload: {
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
    state: typeof state;
    window: DirectLinkView["window"];
    ledger: number;
    ledgerTime: string;
    deploymentVerified: boolean;
    novoFeeStroops: "0";
    currentPrice?: string;
    currentCredits?: { address: string; amount: string }[];
    latestAttempt?: ReturnType<typeof serializeAttempt>;
    delivery?: {
      locked: boolean;
      preview?: string;
      unlocked?: { url: string; note?: string };
    };
  } = {
    linkId: view.linkId.toString(),
    network: view.network,
    contractId: view.contractId,
    asset: view.asset,
    assetSymbol: view.assetSymbol,
    merchantName: meta?.merchantName ?? null,
    title: meta?.title ?? null,
    base: view.base.toString(),
    expiresAt: view.expiresAt.toString(),
    recipients: view.recipients,
    state,
    window: view.window,
    ledger: view.ledger,
    ledgerTime: view.ledgerTime.toString(),
    deploymentVerified: view.deploymentVerified,
    novoFeeStroops: "0",
  };
  if (view.early !== undefined) {
    payload.early = {
      amount: view.early.amount.toString(),
      cutoff: view.early.cutoff.toString(),
    };
  }
  if (view.currentPrice !== undefined) {
    payload.currentPrice = view.currentPrice.toString();
  }
  if (view.currentCredits !== undefined) {
    payload.currentCredits = view.currentCredits.map((c) => ({
      address: c.address,
      amount: c.amount.toString(),
    }));
  }
  if (latestAttempt !== undefined) {
    payload.latestAttempt = serializeAttempt(latestAttempt);
  }
  if (meta?.hasLockedDelivery) {
    const isPaid = view.state.status === "paid";
    const delivery: NonNullable<typeof payload.delivery> = {
      locked: !isPaid,
    };
    if (meta.deliveryPreview) delivery.preview = meta.deliveryPreview;
    if (isPaid && unlocked) {
      delivery.unlocked = {
        url: unlocked.url,
        ...(unlocked.note ? { note: unlocked.note } : {}),
      };
    }
    payload.delivery = delivery;
  }
  return payload;
}

function mapSettlementError(error: SettlementError) {
  switch (error.code) {
    case "NOT_FOUND":
      return json({ code: error.code, error: error.message }, 404);
    case "DEPLOYMENT_MISMATCH":
      return json({ code: error.code, error: error.message }, 503);
    case "PRICE_CHANGED":
      return json(
        {
          code: error.code,
          error: error.message,
          ...(error.currentPrice !== undefined
            ? { currentPrice: error.currentPrice.toString() }
            : {}),
        },
        409,
      );
    case "CLOSED":
    case "EXPIRED":
    case "SELF_PAYMENT":
      return json({ code: error.code, error: error.message }, 409);
    case "INVALID_TERMS":
    case "SIMULATION_FAILED":
    case "SUBMISSION_FAILED":
      return json({ code: error.code, error: error.message }, 400);
  }
}

export function directRoutes(deps: {
  origin: string;
  rpc: SettlementRpc;
  store: DirectCheckoutStore;
}) {
  const { network, contractId } = getActiveDirectPin();

  function guard(
    handle: (req: NextRequest, rawId: string) => Promise<NextResponse>,
  ) {
    return async (req: NextRequest, rawId: string) => {
      const source = req.headers.get("origin");
      if ((source !== null || req.method !== "GET") && source !== deps.origin) {
        return json({ error: "Forbidden" }, 403);
      }
      if (
        req.headers.has("sec-fetch-site") &&
        req.headers.get("sec-fetch-site") !== "same-origin"
      ) {
        return json({ error: "Forbidden" }, 403);
      }
      if (
        req.method === "POST" &&
        req.headers.get("content-type")?.split(";")[0] !== "application/json"
      ) {
        return json({ error: "Expected JSON" }, 415);
      }
      try {
        return await handle(req, rawId);
      } catch (error) {
        if (error instanceof SettlementError) {
          return mapSettlementError(error);
        }
        if (error instanceof z.ZodError) {
          return json({ code: "INVALID_TERMS", error: "Invalid request" }, 400);
        }
        return json({ error: "Service unavailable" }, 503);
      }
    };
  }

  return {
    get: guard(async (req, rawId) => {
      const linkId = parseLinkId(rawId);
      const payer = req.nextUrl.searchParams.get("payer");
      const [view, meta, latestAttempt] = await Promise.all([
        readDirectLink(deps.rpc, linkId),
        deps.store.getPublicLink(network, contractId, linkId),
        payer && StrKey.isValidEd25519PublicKey(payer)
          ? deps.store.getLatestAttempt(network, contractId, linkId, payer)
          : Promise.resolve(undefined),
      ]);
      const unlocked =
        view.state.status === "paid" && meta?.hasLockedDelivery
          ? await deps.store.getUnlockedDelivery(network, contractId, linkId)
          : undefined;
      return json(serializeLink(view, meta, latestAttempt, unlocked));
    }),

    delivery: guard(async (_req, rawId) => {
      const linkId = parseLinkId(rawId);
      const view = await readDirectLink(deps.rpc, linkId);
      if (view.state.status !== "paid") {
        return json(
          {
            code: "DELIVERY_LOCKED",
            error:
              "Complete the USDC payment on Stellar to unlock this deliverable.",
          },
          403,
        );
      }
      const unlocked = await deps.store.getUnlockedDelivery(
        network,
        contractId,
        linkId,
      );
      if (!unlocked) {
        return json(
          {
            code: "NOT_FOUND",
            error: "No deliverable is attached to this payment link.",
          },
          404,
        );
      }
      return json({
        url: unlocked.url,
        ...(unlocked.note ? { note: unlocked.note } : {}),
        ...(unlocked.preview ? { preview: unlocked.preview } : {}),
        payer: view.state.receipt.payer,
        paidAt: view.state.receipt.at.toString(),
      });
    }),

    prepare: guard(async (req, rawId) => {
      const linkId = parseLinkId(rawId);
      const { payer, authorizedPrice } = prepareBodySchema.parse(
        await req.json(),
      );
      if (!StrKey.isValidEd25519PublicKey(payer)) {
        return json(
          { code: "INVALID_TERMS", error: "Invalid payer address" },
          400,
        );
      }
      const latest = await deps.store.getLatestAttempt(
        network,
        contractId,
        linkId,
        payer,
      );
      if (latest?.status === "pending") {
        return json(
          {
            code: "ATTEMPT_PENDING",
            txHash: latest.txHash,
            error: "A payment attempt is already pending confirmation.",
          },
          409,
        );
      }
      const prepared = await preparePay(deps.rpc, {
        linkId,
        payer,
        authorizedPrice: BigInt(authorizedPrice),
      });
      return json({
        xdr: prepared.xdr,
        txHash: prepared.txHash,
        networkFeeStroops: prepared.networkFeeStroops.toString(),
        novoFeeStroops: "0",
        authorizedPrice: prepared.authorizedPrice.toString(),
        credits: prepared.credits.map((c) => ({
          address: c.address,
          amount: c.amount.toString(),
        })),
      });
    }),

    submit: guard(async (req, rawId) => {
      const linkId = parseLinkId(rawId);
      const { payer, authorizedPrice, signedXdr } = submitBodySchema.parse(
        await req.json(),
      );
      if (!StrKey.isValidEd25519PublicKey(payer)) {
        return json(
          { code: "INVALID_TERMS", error: "Invalid payer address" },
          400,
        );
      }
      const txHash = verifySignedPayEnvelope(signedXdr, {
        linkId,
        payer,
        authorizedPrice: BigInt(authorizedPrice),
      });
      let attempt: PaymentAttemptRecord;
      try {
        // Persist before broadcast so dropped responses can always be reconciled.
        attempt = await deps.store.recordPendingAttempt({
          network,
          contractId,
          onChainId: linkId,
          txHash,
          payer,
          authorizedPrice,
        });
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Payment attempt already pending"
        ) {
          return json(
            {
              code: "ATTEMPT_PENDING",
              error: "A payment attempt is already pending confirmation.",
            },
            409,
          );
        }
        throw error;
      }
      if (attempt.status === "confirmed") {
        return json({
          status: "confirmed",
          txHash,
          ...(attempt.ledger !== undefined
            ? { ledger: Number(attempt.ledger) }
            : {}),
        });
      }
      if (attempt.status === "failed") {
        return json(
          {
            status: "failed",
            txHash,
            error: "This payment attempt already failed.",
          },
          422,
        );
      }
      try {
        const outcome = await submitTransaction(deps.rpc, signedXdr);
        if (outcome.status === "confirmed") {
          await deps.store.resolveAttempt(
            network,
            txHash,
            "confirmed",
            BigInt(outcome.ledger),
          );
          return json({
            status: "confirmed",
            txHash,
            ledger: outcome.ledger,
          });
        }
        if (outcome.status === "failed") {
          await deps.store.resolveAttempt(network, txHash, "failed");
          return json({ status: "failed", txHash, error: outcome.reason }, 422);
        }
        return json({ status: "pending", txHash }, 202);
      } catch {
        // Submission outcome is unknown; retain the pending marker for reconciliation.
        return json({ status: "pending", txHash }, 202);
      }
    }),

    status: guard(async (req, rawId) => {
      const linkId = parseLinkId(rawId);
      const txHash = req.nextUrl.searchParams.get("txHash") ?? "";
      if (!TX_HASH_PATTERN.test(txHash)) {
        return json(
          { code: "INVALID_TERMS", error: "Invalid transaction hash" },
          400,
        );
      }
      const attempt = await deps.store.getAttemptByHash(network, txHash);
      if (!attempt || attempt.onChainId !== linkId) {
        return json(
          { code: "NOT_FOUND", error: "Payment attempt not found" },
          404,
        );
      }
      if (attempt.status === "confirmed" || attempt.status === "failed") {
        return json({
          status: attempt.status,
          txHash,
          ...(attempt.ledger !== undefined
            ? { ledger: Number(attempt.ledger) }
            : {}),
        });
      }
      const outcome = await reconcileTransaction(deps.rpc, txHash);
      if (outcome.status === "confirmed") {
        await deps.store.resolveAttempt(
          network,
          txHash,
          "confirmed",
          BigInt(outcome.ledger),
        );
        return json({
          status: "confirmed",
          txHash,
          ledger: outcome.ledger,
        });
      }
      if (outcome.status === "failed") {
        await deps.store.resolveAttempt(network, txHash, "failed");
        return json({ status: "failed", txHash, error: outcome.reason });
      }
      return json({ status: "pending", txHash });
    }),
  };
}
