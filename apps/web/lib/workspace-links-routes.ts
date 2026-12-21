import type { DirectCheckoutStore } from "@novo/database";
import type { createIdentity } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  SettlementError,
  getActiveDirectPin,
  prepareCancel,
  preparePublish,
  readDirectLink,
  submitTransaction,
  verifySignedCancelEnvelope,
  verifySignedPublishEnvelope,
  type SettlementRpc,
} from "./direct-settlement";

const LINK_ID_PATTERN = /^[1-9]\d{0,18}$/;
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;

const recipientSchema = z
  .object({
    address: z.string().length(56),
    bps: z.number().int().min(1).max(10_000),
  })
  .strict();

const preparePublishSchema = z
  .object({
    merchantName: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(120),
    base: z.string().regex(POSITIVE_INT_PATTERN),
    early: z
      .object({
        amount: z.string().regex(POSITIVE_INT_PATTERN),
        cutoff: z.string().regex(POSITIVE_INT_PATTERN),
      })
      .strict()
      .optional(),
    expiresAt: z.string().regex(POSITIVE_INT_PATTERN),
    recipients: z.array(recipientSchema).min(1).max(16),
  })
  .strict();

const httpsUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }, "Deliverable URL must use https://");

const submitPublishSchema = z
  .object({
    signedXdr: z.string().min(1).max(16384),
    merchantName: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(120),
    recipientLabels: z.record(z.string().length(56), z.string().trim().max(60)),
    deliveryPreview: z.string().trim().max(280).optional(),
    deliveryUrl: httpsUrlSchema.optional(),
    deliveryNote: z.string().trim().max(280).optional(),
  })
  .strict();

const prepareCancelSchema = z
  .object({
    linkId: z.string().regex(LINK_ID_PATTERN),
  })
  .strict();

const submitCancelSchema = z
  .object({
    linkId: z.string().regex(LINK_ID_PATTERN),
    signedXdr: z.string().min(1).max(16384),
  })
  .strict();

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function mapSettlementError(error: SettlementError) {
  switch (error.code) {
    case "NOT_FOUND":
      return json({ code: error.code, error: error.message }, 404);
    case "DEPLOYMENT_MISMATCH":
      return json({ code: error.code, error: error.message }, 503);
    case "PRICE_CHANGED":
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

export function workspaceLinksRoutes(deps: {
  origin: string;
  auth: ReturnType<typeof createIdentity>;
  rpc: SettlementRpc;
  store: DirectCheckoutStore;
}) {
  const { network, contractId } = getActiveDirectPin();
  const secure = deps.origin.startsWith("https://");
  const sessionCookie = (secure ? "__Host-novo-" : "novo-local-") + "session";
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: "strict" as const,
    path: "/",
  };

  async function requireSession(req: NextRequest) {
    const rawCookie = req.cookies.get(sessionCookie)?.value ?? "";
    const [token, id] = rawCookie.split(".");
    const account = req.headers.get("x-novo-account");
    const headerNetwork = req.headers.get("x-novo-network");
    if (!token || !id || !account || !headerNetwork) {
      return null;
    }
    try {
      const ownerId = await deps.auth.authorizeWorkspaceAccess(
        token,
        { account, network: headerNetwork },
        id,
      );
      return { ownerId, account, network: headerNetwork };
    } catch {
      return null;
    }
  }

  function unauthorized() {
    const res = json({ error: "Unauthorized" }, 401);
    res.cookies.set(sessionCookie, "", { ...cookieOptions, maxAge: 0 });
    return res;
  }

  function guard(
    handle: (
      req: NextRequest,
      session: { ownerId: string; account: string; network: string },
    ) => Promise<NextResponse>,
  ) {
    return async (req: NextRequest) => {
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
      const session = await requireSession(req);
      if (!session) return unauthorized();
      try {
        return await handle(req, session);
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
    list: guard(async (_req, session) => {
      const rows = await deps.store.listOwnerLinks(
        session.ownerId,
        network,
        contractId,
      );
      const links = await Promise.all(
        rows.map(async (row) => {
          const baseItem = {
            linkId: row.onChainId.toString(),
            merchantName: row.merchantName,
            title: row.title,
            recipientLabels: row.recipientLabels,
            sharePath: `/pay/${row.onChainId.toString()}`,
            createdAt: row.createdAt.toISOString(),
            ...(row.hasLockedDelivery ? { hasLockedDelivery: true } : {}),
            ...(row.deliveryPreview
              ? { deliveryPreview: row.deliveryPreview }
              : {}),
          };
          try {
            const view = await readDirectLink(deps.rpc, row.onChainId);
            const item: typeof baseItem & {
              onChainError: false;
              state: string;
              window: string;
              base: string;
              early?: { amount: string; cutoff: string };
              expiresAt: string;
              currentPrice?: string;
              paidPrice?: string;
              recipients: { address: string; bps: number }[];
            } = {
              ...baseItem,
              onChainError: false,
              state: view.state.status,
              window: view.window,
              base: view.base.toString(),
              expiresAt: view.expiresAt.toString(),
              recipients: view.recipients,
            };
            if (view.early !== undefined) {
              item.early = {
                amount: view.early.amount.toString(),
                cutoff: view.early.cutoff.toString(),
              };
            }
            if (view.currentPrice !== undefined) {
              item.currentPrice = view.currentPrice.toString();
            }
            if (view.state.status === "paid") {
              item.paidPrice = view.state.receipt.price.toString();
            }
            return item;
          } catch {
            return { ...baseItem, onChainError: true as const };
          }
        }),
      );
      return json({ links });
    }),

    preparePublish: guard(async (req, session) => {
      const parsed = preparePublishSchema.parse(await req.json());
      const input = {
        creator: session.account,
        base: BigInt(parsed.base),
        expiresAt: BigInt(parsed.expiresAt),
        recipients: parsed.recipients,
        ...(parsed.early !== undefined
          ? {
              early: {
                amount: BigInt(parsed.early.amount),
                cutoff: BigInt(parsed.early.cutoff),
              },
            }
          : {}),
      };
      const prepared = await preparePublish(deps.rpc, input);
      return json({
        xdr: prepared.xdr,
        txHash: prepared.txHash,
        predictedLinkId: prepared.predictedLinkId.toString(),
        networkFeeStroops: prepared.networkFeeStroops.toString(),
        novoFeeStroops: "0",
      });
    }),

    submitPublish: guard(async (req, session) => {
      const parsed = submitPublishSchema.parse(await req.json());
      verifySignedPublishEnvelope(parsed.signedXdr, session.account);
      const outcome = await submitTransaction(deps.rpc, parsed.signedXdr);
      if (outcome.status === "failed") {
        return json(
          { status: "failed", txHash: outcome.txHash, error: outcome.reason },
          422,
        );
      }
      if (outcome.status === "pending") {
        return json({ status: "pending", txHash: outcome.txHash }, 202);
      }
      const rawId = outcome.returnValue;
      if (
        typeof rawId !== "bigint" &&
        !(typeof rawId === "number" && Number.isSafeInteger(rawId))
      ) {
        return json(
          {
            status: "confirmed",
            txHash: outcome.txHash,
            ledger: outcome.ledger,
            error: "Link confirmed on Testnet, but ID could not be read.",
          },
          502,
        );
      }
      const onChainId = BigInt(rawId);
      const cleanedLabels: Record<string, string> = {};
      for (const [address, label] of Object.entries(parsed.recipientLabels)) {
        if (label) cleanedLabels[address] = label;
      }
      await deps.store.saveLinkMetadata({
        network,
        contractId,
        onChainId,
        ownerId: session.ownerId,
        merchantName: parsed.merchantName,
        title: parsed.title,
        recipientLabels: cleanedLabels,
        ...(parsed.deliveryUrl
          ? {
              deliveryUrl: parsed.deliveryUrl,
              ...(parsed.deliveryPreview
                ? { deliveryPreview: parsed.deliveryPreview }
                : {}),
              ...(parsed.deliveryNote
                ? { deliveryNote: parsed.deliveryNote }
                : {}),
            }
          : {}),
      });
      return json({
        status: "confirmed",
        txHash: outcome.txHash,
        ledger: outcome.ledger,
        linkId: onChainId.toString(),
        sharePath: `/pay/${onChainId.toString()}`,
      });
    }),

    prepareCancel: guard(async (req, session) => {
      const { linkId } = prepareCancelSchema.parse(await req.json());
      const prepared = await prepareCancel(deps.rpc, {
        linkId: BigInt(linkId),
        creator: session.account,
      });
      return json({
        xdr: prepared.xdr,
        txHash: prepared.txHash,
        networkFeeStroops: prepared.networkFeeStroops.toString(),
        novoFeeStroops: "0",
      });
    }),

    submitCancel: guard(async (req, session) => {
      const { linkId, signedXdr } = submitCancelSchema.parse(await req.json());
      verifySignedCancelEnvelope(signedXdr, {
        linkId: BigInt(linkId),
        creator: session.account,
      });
      const outcome = await submitTransaction(deps.rpc, signedXdr);
      if (outcome.status === "failed") {
        return json(
          { status: "failed", txHash: outcome.txHash, error: outcome.reason },
          422,
        );
      }
      if (outcome.status === "pending") {
        return json({ status: "pending", txHash: outcome.txHash }, 202);
      }
      return json({
        status: "confirmed",
        txHash: outcome.txHash,
        ledger: outcome.ledger,
        linkId,
      });
    }),
  };
}
