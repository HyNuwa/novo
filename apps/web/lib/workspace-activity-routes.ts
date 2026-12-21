import type {
  DashboardActivityItem,
  ReconciliationCursor,
  ReconciliationStore,
  SettlementProjectionStatus,
  WorkspaceNotification,
} from "@novo/database";
import type { createIdentity } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import { getActiveDirectPin } from "./direct-settlement";

const ID_PATTERN = /^[1-9]\d{0,18}$/;
const ALLOWED_STATUSES = new Set([
  "all",
  "open",
  "paid",
  "cancelled",
  "expired",
]);

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function serializeCursor(cursor: ReconciliationCursor) {
  return {
    lastVerifiedLedger: cursor.lastVerifiedLedger.toString(),
    lastScannedId: cursor.lastScannedId.toString(),
    retentionGap: cursor.retentionGap,
    ...(cursor.gapReason !== undefined ? { gapReason: cursor.gapReason } : {}),
    updatedAt: cursor.updatedAt.toISOString(),
  };
}

function serializeActivityItem(item: DashboardActivityItem) {
  return {
    onChainId: item.onChainId.toString(),
    status: item.status,
    role: item.role,
    asset: item.asset,
    merchantName: item.merchantName,
    title: item.title,
    grossPrice: item.grossPrice,
    ownCredit: item.ownCredit,
    ...(item.ownBps !== undefined ? { ownBps: item.ownBps } : {}),
    expiresAt: item.expiresAt.toString(),
    verifiedLedger: item.verifiedLedger.toString(),
    ...(item.paidAt !== undefined ? { paidAt: item.paidAt.toString() } : {}),
    ...(item.txHash !== undefined ? { txHash: item.txHash } : {}),
    ...(item.allCredits !== undefined ? { allCredits: item.allCredits } : {}),
  };
}

function serializeNotification(notice: WorkspaceNotification) {
  return {
    id: notice.id.toString(),
    onChainId: notice.onChainId.toString(),
    kind: notice.kind,
    payload: notice.payload,
    read: notice.readAt !== undefined,
    ...(notice.readAt !== undefined
      ? { readAt: notice.readAt.toISOString() }
      : {}),
    createdAt: notice.createdAt.toISOString(),
  };
}

export function workspaceActivityRoutes(deps: {
  origin: string;
  auth: ReturnType<typeof createIdentity>;
  reconciliation: ReconciliationStore;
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

  function guard<TArgs extends unknown[]>(
    handle: (
      req: NextRequest,
      session: { ownerId: string; account: string; network: string },
      ...args: TArgs
    ) => Promise<NextResponse>,
  ) {
    return async (req: NextRequest, ...args: TArgs) => {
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
      } catch {
        return json({ error: "Service unavailable" }, 503);
      }
    };
  }

  return {
    activity: guard(async (req, session) => {
      const rawStatus = req.nextUrl.searchParams.get("status") ?? "all";
      if (!ALLOWED_STATUSES.has(rawStatus)) {
        return json({ error: "Invalid status filter" }, 400);
      }
      const summary = await deps.reconciliation.getDashboardSummary({
        network,
        contractId,
        viewerAddress: session.account,
        viewerOwnerId: session.ownerId,
        status: rawStatus as SettlementProjectionStatus | "all",
      });
      return json({
        cursor: summary.cursor ? serializeCursor(summary.cursor) : null,
        totals: summary.totals,
        items: summary.items.map(serializeActivityItem),
      });
    }),

    notifications: guard(async (_req, session) => {
      const rows = await deps.reconciliation.listNotifications(
        network,
        session.account,
      );
      const unreadCount = rows.filter((n) => n.readAt === undefined).length;
      return json({
        unreadCount,
        notifications: rows.map(serializeNotification),
      });
    }),

    markRead: guard(async (_req, session, rawId: string) => {
      if (!ID_PATTERN.test(rawId)) {
        return json({ error: "Invalid notification ID" }, 400);
      }
      const updated = await deps.reconciliation.markNotificationRead(
        network,
        session.account,
        BigInt(rawId),
      );
      if (!updated) {
        return json({ error: "Notification not found" }, 404);
      }
      return json({ read: true, id: rawId });
    }),
  };
}
