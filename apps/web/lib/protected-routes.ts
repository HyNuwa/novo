import {
  calculateProtectedRelease,
  calculateProtectedResolution,
} from "@novo/domain";
import type { EscrowAgreementView, ProtectedEscrowStore } from "@novo/database";
import type { createIdentity } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  LOCK_RISK_DISCLOSURE,
  ProtectedEscrowError,
  getActiveEscrowPins,
  expectedTargetForAction,
  inspectDeployProgress,
  prepareEscrowAction,
  prepareEscrowDeployStep,
  submitEscrowEnvelope,
  verifyAgreementContracts,
  verifySignedDeployEnvelope,
  verifySignedEscrowEnvelope,
  type EscrowPrepareActionInput,
  type EscrowRpc,
} from "./protected-escrow";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const NONNEG_INT_RE = /^(?:0|[1-9]\d*)$/;
const INDEX_RE = /^(?:0|[1-9]|1[0-5])$/;
const STELLAR_ADDR_RE = /^[GC][A-Z2-7]{55}$/;
const CONTRACT_ID_RE = /^C[A-Z2-7]{55}$/;

const criterionSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    label: z.string().trim().min(1).max(80),
    requiredEvidence: z.string().trim().min(1).max(160),
  })
  .strict();

const recipientSchema = z
  .object({
    address: z.string().regex(STELLAR_ADDR_RE),
    bps: z.number().int().min(1).max(10_000),
  })
  .strict();

const milestoneSchema = z
  .object({
    title: z.string().trim().min(1).max(80),
    amount: z.string().regex(POSITIVE_INT_RE),
    revisionAllowance: z.number().int().min(0).max(20),
    criteria: z.array(criterionSchema).min(1).max(16),
    recipients: z.array(recipientSchema).min(1).max(16),
  })
  .strict();

const createSchema = z
  .object({
    clientAddress: z.string().regex(STELLAR_ADDR_RE),
    resolverAddress: z.string().regex(STELLAR_ADDR_RE),
    merchantName: z.string().trim().min(1).max(80),
    title: z.string().trim().min(1).max(120),
    principal: z.string().regex(POSITIVE_INT_RE),
    recipientLabels: z
      .record(z.string().regex(STELLAR_ADDR_RE), z.string().trim().max(60))
      .optional(),
    milestones: z.array(milestoneSchema).min(2).max(16),
  })
  .strict();

const acceptSchema = z
  .object({
    termsHash: z.string().regex(/^[0-9a-f]{64}$/i),
  })
  .strict();

const bindSchema = z
  .object({
    escrowContractId: z.string().regex(CONTRACT_ID_RE),
    releaseRouteId: z.string().regex(CONTRACT_ID_RE),
    resolutionRouteId: z.string().regex(CONTRACT_ID_RE),
    adminAddress: z.string().regex(STELLAR_ADDR_RE),
    feeAddress: z.string().regex(STELLAR_ADDR_RE),
  })
  .strict();

const deliverSchema = z
  .object({
    evidence: z
      .array(
        z
          .object({
            criterionId: z.string().trim().min(1).max(40),
            reference: z.string().trim().min(1).max(500),
          })
          .strict(),
      )
      .min(1)
      .max(16),
    lockedDeliveryUrl: z
      .string()
      .trim()
      .max(2048)
      .refine((value) => {
        try {
          return new URL(value).protocol === "https:";
        } catch {
          return false;
        }
      }, "Deliverable URL must use https://")
      .optional(),
    lockedDeliveryPreview: z.string().trim().max(280).optional(),
    lockedDeliveryNote: z.string().trim().max(280).optional(),
  })
  .strict();

const revisionSchema = z
  .object({
    targetVersion: z.number().int().min(1),
    unmetCriteria: z.array(z.string().trim().min(1).max(40)).min(1).max(16),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

const prepareActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("fund"),
      amount: z.string().regex(POSITIVE_INT_RE),
    })
    .strict(),
  z
    .object({
      action: z.literal("deliver"),
      milestoneIndex: z.number().int().min(0).max(15),
      evidenceRef: z.string().trim().min(1).max(200),
    })
    .strict(),
  z
    .object({
      action: z.literal("approve"),
      milestoneIndex: z.number().int().min(0).max(15),
    })
    .strict(),
  z
    .object({
      action: z.literal("release"),
      milestoneIndex: z.number().int().min(0).max(15),
    })
    .strict(),
  z
    .object({
      action: z.literal("dispute"),
      milestoneIndex: z.number().int().min(0).max(15),
      reason: z.string().trim().min(1).max(300),
    })
    .strict(),
  z
    .object({
      action: z.literal("resolve"),
      milestoneIndex: z.number().int().min(0).max(15),
      clientGross: z.string().regex(NONNEG_INT_RE),
      teamGross: z.string().regex(NONNEG_INT_RE),
    })
    .strict(),
  z
    .object({
      action: z.literal("withdraw_excess"),
      amount: z.string().regex(POSITIVE_INT_RE),
    })
    .strict(),
]);

const deployStepSchema = z.enum([
  "deploy_escrow",
  "deploy_release",
  "deploy_resolution",
  "initialize_escrow",
]);

const prepareDeploySchema = z
  .object({
    step: deployStepSchema,
    feeAddress: z.string().regex(/^G[A-Z2-7]{55}$/),
  })
  .strict();

const submitDeploySchema = z
  .object({
    step: deployStepSchema,
    signedXdr: z.string().min(1).max(32768),
  })
  .strict();

const submitActionSchema = z
  .object({
    action: z.enum([
      "fund",
      "deliver",
      "approve",
      "release",
      "dispute",
      "resolve",
      "withdraw_excess",
    ]),
    signedXdr: z.string().min(1).max(32768),
    milestoneIndex: z.number().int().min(0).max(15).optional(),
    amount: z.string().regex(POSITIVE_INT_RE).optional(),
    reason: z.string().trim().min(1).max(300).optional(),
    clientGross: z.string().regex(NONNEG_INT_RE).optional(),
    teamGross: z.string().regex(NONNEG_INT_RE).optional(),
  })
  .strict();

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function mapError(error: ProtectedEscrowError) {
  switch (error.code) {
    case "FEATURE_DISABLED":
      return json({ code: error.code, error: error.message }, 503);
    case "ROLE_MISMATCH":
      return json({ code: error.code, error: error.message }, 403);
    case "PIN_MISMATCH":
      return json({ code: error.code, error: error.message }, 409);
    case "ENVELOPE_MISMATCH":
    case "INVALID_TERMS":
    case "SIMULATION_FAILED":
    case "SUBMISSION_FAILED":
      return json({ code: error.code, error: error.message }, 400);
  }
}

export function protectedEscrowRoutes(deps: {
  origin: string;
  enabled: boolean;
  auth: ReturnType<typeof createIdentity>;
  rpc: EscrowRpc;
  escrow: ProtectedEscrowStore;
  defaultFeeAddress?: string;
  nowSec?: () => bigint;
}) {
  const { network, usdcSac, feeBps } = getActiveEscrowPins();
  const secure = deps.origin.startsWith("https://");
  const sessionCookie = (secure ? "__Host-novo-" : "novo-local-") + "session";
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: "strict" as const,
    path: "/",
  };
  const clock = deps.nowSec ?? (() => BigInt(Math.floor(Date.now() / 1000)));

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

  function guard<TArgs extends unknown[]>(
    handle: (
      req: NextRequest,
      session: { ownerId: string; account: string; network: string },
      ...args: TArgs
    ) => Promise<NextResponse>,
  ) {
    return async (req: NextRequest, ...args: TArgs) => {
      if (!deps.enabled) {
        return json(
          {
            code: "PROTECTED_DISABLED",
            error: "Protected checkout is disabled for this deployment.",
          },
          503,
        );
      }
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
        return await handle(req, session, ...args);
      } catch (error) {
        if (error instanceof ProtectedEscrowError) {
          return mapError(error);
        }
        if (error instanceof z.ZodError) {
          return json({ code: "INVALID_TERMS", error: "Invalid request" }, 400);
        }
        const message =
          error instanceof Error ? error.message : "Request failed";
        if (/Only the |Not authorized/i.test(message)) {
          return json({ code: "ROLE_MISMATCH", error: message }, 403);
        }
        if (/not found/i.test(message)) {
          return json({ error: message }, 404);
        }
        if (
          /changed|stale|deadline|rounds|Cannot purge|already|no longer|must be|Missing evidence|Invalid|Nonpositive|do not reconcile/i.test(
            message,
          )
        ) {
          return json({ code: "INVALID_TERMS", error: message }, 400);
        }
        return json({ error: "Service unavailable" }, 503);
      }
    };
  }

  async function requireAgreement(
    id: string,
    session: { ownerId: string; account: string },
  ): Promise<EscrowAgreementView | NextResponse> {
    if (!UUID_RE.test(id)) {
      return json({ error: "Invalid agreement ID" }, 400);
    }
    const view = await deps.escrow.getAgreementForViewer({
      agreementId: id,
      viewerAddress: session.account,
      viewerOwnerId: session.ownerId,
      nowSec: clock(),
    });
    if (!view) {
      return json({ error: "Forbidden" }, 403);
    }
    return view;
  }

  return {
    list: guard(async (_req, session) => {
      const [agreements, heldInEscrow] = await Promise.all([
        deps.escrow.listAgreementsForViewer({
          network,
          viewerAddress: session.account,
          viewerOwnerId: session.ownerId,
          nowSec: clock(),
        }),
        deps.escrow.getHeldInEscrowTotal(network, session.account),
      ]);
      return json({
        enabled: true,
        heldInEscrow,
        agreements,
      });
    }),

    create: guard(async (req, session) => {
      const parsed = createSchema.parse(await req.json());
      const created = await deps.escrow.createDraft({
        network,
        creatorOwnerId: session.ownerId,
        creatorAddress: session.account,
        clientAddress: parsed.clientAddress,
        resolverAddress: parsed.resolverAddress,
        asset: usdcSac,
        merchantName: parsed.merchantName,
        title: parsed.title,
        principal: parsed.principal,
        feeBps: Number(feeBps),
        recipientLabels: parsed.recipientLabels ?? {},
        milestones: parsed.milestones,
      });
      return json(
        {
          id: created.id,
          termsHash: created.termsHash,
          lockRiskDisclosure: LOCK_RISK_DISCLOSURE,
        },
        201,
      );
    }),

    get: guard(async (_req, session, rawId: string) => {
      const view = await requireAgreement(rawId, session);
      if (view instanceof NextResponse) return view;
      return json({
        agreement: view,
        lockRiskDisclosure: LOCK_RISK_DISCLOSURE,
      });
    }),

    accept: guard(async (req, session, rawId: string) => {
      if (!UUID_RE.test(rawId)) {
        return json({ error: "Invalid agreement ID" }, 400);
      }
      const parsed = acceptSchema.parse(await req.json());
      await deps.escrow.acceptTerms({
        agreementId: rawId,
        clientAddress: session.account,
        termsHash: parsed.termsHash.toLowerCase(),
      });
      return json({ accepted: true, agreementId: rawId });
    }),

    deployStatus: guard(async (_req, session, rawId: string) => {
      const view = await requireAgreement(rawId, session);
      if (view instanceof NextResponse) return view;
      if (view.role !== "creator") {
        return json({ error: "Only creator may inspect deployment" }, 403);
      }
      if (view.status !== "accepted") {
        return json(
          { error: "Agreement must be accepted before deployment" },
          400,
        );
      }
      const progress = await inspectDeployProgress(
        deps.rpc,
        view,
        deps.defaultFeeAddress,
      );
      return json(progress);
    }),

    prepareDeploy: guard(async (req, session, rawId: string) => {
      const view = await requireAgreement(rawId, session);
      if (view instanceof NextResponse) return view;
      if (view.role !== "creator") {
        return json({ error: "Only creator may deploy contracts" }, 403);
      }
      const parsed = prepareDeploySchema.parse(await req.json());
      const prepared = await prepareEscrowDeployStep(deps.rpc, view, {
        actor: session.account,
        step: parsed.step,
        feeAddress: parsed.feeAddress,
      });
      return json(prepared);
    }),

    submitDeploy: guard(async (req, session, rawId: string) => {
      const view = await requireAgreement(rawId, session);
      if (view instanceof NextResponse) return view;
      if (view.role !== "creator") {
        return json({ error: "Only creator may submit deployment" }, 403);
      }
      const parsed = submitDeploySchema.parse(await req.json());
      verifySignedDeployEnvelope(parsed.signedXdr, {
        actor: session.account,
        step: parsed.step,
        agreementId: rawId,
      });
      const submitted = await submitEscrowEnvelope(deps.rpc, parsed.signedXdr);
      if (submitted.status === "pending") {
        return json({ status: "pending", txHash: submitted.txHash }, 202);
      }
      if (submitted.status === "failed") {
        return json(
          {
            status: "failed",
            txHash: submitted.txHash,
            error: submitted.error,
          },
          422,
        );
      }
      return json({
        status: "confirmed",
        txHash: submitted.txHash,
        ledger: submitted.ledger,
      });
    }),

    bind: guard(async (req, session, rawId: string) => {
      const view = await requireAgreement(rawId, session);
      if (view instanceof NextResponse) return view;
      if (view.role !== "creator") {
        return json({ error: "Only creator may bind contracts" }, 403);
      }
      const parsed = bindSchema.parse(await req.json());
      if (
        !view.creatorAddress ||
        !view.clientAddress ||
        !view.resolverAddress
      ) {
        return json({ error: "Agreement roles missing" }, 400);
      }
      await verifyAgreementContracts(deps.rpc, {
        escrowContractId: parsed.escrowContractId,
        releaseRouteId: parsed.releaseRouteId,
        resolutionRouteId: parsed.resolutionRouteId,
        adminAddress: parsed.adminAddress,
        feeAddress: parsed.feeAddress,
        asset: view.asset,
        creatorAddress: view.creatorAddress,
        clientAddress: view.clientAddress,
        resolverAddress: view.resolverAddress,
        milestones: view.milestones.map((ms) => ({
          amount: ms.amount,
          recipients: ms.recipients ?? [],
        })),
      });
      await deps.escrow.bindContracts({
        agreementId: rawId,
        creatorOwnerId: session.ownerId,
        escrowContractId: parsed.escrowContractId,
        releaseRouteId: parsed.releaseRouteId,
        resolutionRouteId: parsed.resolutionRouteId,
        adminAddress: parsed.adminAddress,
        feeAddress: parsed.feeAddress,
      });
      return json({ bound: true, status: "awaiting_funding" });
    }),

    deliver: guard(async (req, session, rawId: string, rawIndex: string) => {
      if (!UUID_RE.test(rawId) || !INDEX_RE.test(rawIndex)) {
        return json({ error: "Invalid agreement or milestone index" }, 400);
      }
      const parsed = deliverSchema.parse(await req.json());
      const result = await deps.escrow.submitDelivery({
        agreementId: rawId,
        milestoneIndex: Number(rawIndex),
        creatorAddress: session.account,
        evidence: parsed.evidence,
        submittedAtSec: clock(),
        ...(parsed.lockedDeliveryUrl
          ? {
              lockedDeliveryUrl: parsed.lockedDeliveryUrl,
              ...(parsed.lockedDeliveryPreview
                ? { lockedDeliveryPreview: parsed.lockedDeliveryPreview }
                : {}),
              ...(parsed.lockedDeliveryNote
                ? { lockedDeliveryNote: parsed.lockedDeliveryNote }
                : {}),
            }
          : {}),
      });
      return json({
        version: result.version,
        reviewDeadline: result.reviewDeadline.toString(),
      });
    }),

    revision: guard(async (req, session, rawId: string, rawIndex: string) => {
      if (!UUID_RE.test(rawId) || !INDEX_RE.test(rawIndex)) {
        return json({ error: "Invalid agreement or milestone index" }, 400);
      }
      const parsed = revisionSchema.parse(await req.json());
      const result = await deps.escrow.requestRevision({
        agreementId: rawId,
        milestoneIndex: Number(rawIndex),
        clientAddress: session.account,
        targetVersion: parsed.targetVersion,
        unmetCriteria: parsed.unmetCriteria,
        reason: parsed.reason,
        nowSec: clock(),
      });
      return json(result);
    }),

    purge: guard(async (_req, session, rawId: string, rawIndex: string) => {
      if (!UUID_RE.test(rawId) || !INDEX_RE.test(rawIndex)) {
        return json({ error: "Invalid agreement or milestone index" }, 400);
      }
      const result = await deps.escrow.purgeResolvedEvidence({
        agreementId: rawId,
        milestoneIndex: Number(rawIndex),
        actorAddress: session.account,
      });
      return json(result);
    }),

    prepareAction: guard(async (req, session, rawId: string) => {
      const view = await requireAgreement(rawId, session);
      if (view instanceof NextResponse) return view;
      const parsed = prepareActionSchema.parse(await req.json());
      let input: EscrowPrepareActionInput;
      switch (parsed.action) {
        case "fund":
          input = {
            action: "fund",
            actor: session.account,
            amount: BigInt(parsed.amount),
          };
          break;
        case "deliver":
          input = {
            action: "deliver",
            actor: session.account,
            milestoneIndex: parsed.milestoneIndex,
            evidenceRef: parsed.evidenceRef,
          };
          break;
        case "approve":
          input = {
            action: "approve",
            actor: session.account,
            milestoneIndex: parsed.milestoneIndex,
          };
          break;
        case "release":
          input = {
            action: "release",
            actor: session.account,
            milestoneIndex: parsed.milestoneIndex,
          };
          break;
        case "dispute":
          input = {
            action: "dispute",
            actor: session.account,
            milestoneIndex: parsed.milestoneIndex,
            reason: parsed.reason,
          };
          break;
        case "resolve":
          input = {
            action: "resolve",
            actor: session.account,
            milestoneIndex: parsed.milestoneIndex,
            clientGross: BigInt(parsed.clientGross),
            teamGross: BigInt(parsed.teamGross),
          };
          break;
        case "withdraw_excess":
          input = {
            action: "withdraw_excess",
            actor: session.account,
            amount: BigInt(parsed.amount),
          };
          break;
      }
      const prepared = await prepareEscrowAction(deps.rpc, view, input);
      return json(prepared);
    }),

    submitAction: guard(async (req, session, rawId: string) => {
      const view = await requireAgreement(rawId, session);
      if (view instanceof NextResponse) return view;
      const parsed = submitActionSchema.parse(await req.json());
      const expected = expectedTargetForAction(view, parsed.action);
      const txHash = verifySignedEscrowEnvelope(parsed.signedXdr, {
        actor: session.account,
        contractId: expected.contractId,
        fnName: expected.fnName,
      });

      const attemptInput: {
        network: string;
        agreementId: string;
        milestoneIndex?: number;
        action: typeof parsed.action;
        txHash: string;
        actorAddress: string;
      } = {
        network,
        agreementId: rawId,
        action: parsed.action,
        txHash,
        actorAddress: session.account,
      };
      if (parsed.milestoneIndex !== undefined) {
        attemptInput.milestoneIndex = parsed.milestoneIndex;
      }
      await deps.escrow.recordAttempt(attemptInput);

      const submitted = await submitEscrowEnvelope(deps.rpc, parsed.signedXdr);
      if (submitted.status === "pending") {
        return json({ status: "pending", txHash: submitted.txHash }, 202);
      }
      if (submitted.status === "failed") {
        await deps.escrow.resolveAttempt({
          network,
          txHash: submitted.txHash,
          status: "failed",
        });
        return json(
          {
            status: "failed",
            txHash: submitted.txHash,
            error: submitted.error,
          },
          422,
        );
      }

      await deps.escrow.resolveAttempt({
        network,
        txHash: submitted.txHash,
        status: "confirmed",
        ledger: BigInt(submitted.ledger),
      });

      if (parsed.action === "fund" && parsed.amount) {
        const nextFunded = (
          BigInt(view.fundedAmount) + BigInt(parsed.amount)
        ).toString();
        await deps.escrow.recordFunding({
          agreementId: rawId,
          newFundedAmount: nextFunded,
        });
      } else if (
        parsed.action === "approve" &&
        parsed.milestoneIndex !== undefined
      ) {
        await deps.escrow.recordApproval({
          agreementId: rawId,
          milestoneIndex: parsed.milestoneIndex,
          clientAddress: session.account,
        });
      } else if (
        parsed.action === "release" &&
        parsed.milestoneIndex !== undefined
      ) {
        const ms = view.milestones.find(
          (m) => m.index === parsed.milestoneIndex,
        );
        if (!ms || !ms.recipients) {
          throw new ProtectedEscrowError("INVALID_TERMS", "Milestone missing");
        }
        const b = calculateProtectedRelease(
          BigInt(ms.amount),
          BigInt(view.feeBps),
          ms.recipients.map((r) => ({
            address: r.address,
            bps: BigInt(r.bps),
          })),
        );
        await deps.escrow.recordRelease({
          agreementId: rawId,
          milestoneIndex: parsed.milestoneIndex,
          releasedAmount: b.teamNet.toString(),
          escrowFee: b.escrowFee.toString(),
          credits: b.credits.map((c) => ({
            address: c.address,
            amount: c.amount.toString(),
          })),
          txHash: submitted.txHash,
          ledger: BigInt(submitted.ledger),
        });
      } else if (
        parsed.action === "dispute" &&
        parsed.milestoneIndex !== undefined
      ) {
        await deps.escrow.recordDispute({
          agreementId: rawId,
          milestoneIndex: parsed.milestoneIndex,
          actorAddress: session.account,
          reason: parsed.reason ?? "Dispute opened",
        });
      } else if (
        parsed.action === "resolve" &&
        parsed.milestoneIndex !== undefined &&
        parsed.clientGross !== undefined &&
        parsed.teamGross !== undefined
      ) {
        const ms = view.milestones.find(
          (m) => m.index === parsed.milestoneIndex,
        );
        if (!ms || !ms.recipients) {
          throw new ProtectedEscrowError("INVALID_TERMS", "Milestone missing");
        }
        const b = calculateProtectedResolution(
          BigInt(ms.amount),
          BigInt(parsed.clientGross),
          BigInt(parsed.teamGross),
          BigInt(view.feeBps),
          ms.recipients.map((r) => ({
            address: r.address,
            bps: BigInt(r.bps),
          })),
        );
        await deps.escrow.recordResolution({
          agreementId: rawId,
          milestoneIndex: parsed.milestoneIndex,
          resolverAddress: session.account,
          teamReleasedAmount: b.teamNet.toString(),
          clientReturnedAmount: b.clientNet.toString(),
          escrowFee: b.totalFee.toString(),
          credits: b.teamCredits.map((c) => ({
            address: c.address,
            amount: c.amount.toString(),
          })),
          txHash: submitted.txHash,
          ledger: BigInt(submitted.ledger),
        });
      }

      return json({
        status: "confirmed",
        txHash: submitted.txHash,
        ledger: submitted.ledger,
      });
    }),
  };
}
