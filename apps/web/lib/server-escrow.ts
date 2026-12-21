import { protectedEscrowStore, workspaceStore } from "@novo/database";
import { createIdentity, signingKey } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import { createTestnetEscrowRpc } from "./protected-escrow";
import { protectedEscrowRoutes } from "./protected-routes";
import {
  getServerDb,
  readServerNetwork,
  readServerOrigin,
} from "./server-config";

function configure() {
  const enabled = process.env.NOVO_PROTECTED_CHECKOUT_ENABLED === "true";
  const { NOVO_AUTH_SECRET } = process.env;
  if (!enabled) {
    return null;
  }
  if (!NOVO_AUTH_SECRET) {
    throw new Error("Missing configuration");
  }
  const url = readServerOrigin();
  const db = getServerDb();
  const defaultFeeAddress =
    process.env.NOVO_ESCROW_FEE_ADDRESS ??
    process.env.NOVO_TESTNET_ESCROW_FEE_ADDRESS;
  return protectedEscrowRoutes({
    origin: url.origin,
    enabled: true,
    auth: createIdentity(
      signingKey(NOVO_AUTH_SECRET),
      url.hostname,
      workspaceStore(db),
      readServerNetwork(),
    ),
    rpc: createTestnetEscrowRpc(),
    escrow: protectedEscrowStore(db),
    ...(defaultFeeAddress ? { defaultFeeAddress } : {}),
  });
}

let routes: ReturnType<typeof protectedEscrowRoutes> | null | undefined;

function disabledResponse() {
  return NextResponse.json(
    {
      code: "PROTECTED_DISABLED",
      error: "Protected checkout is disabled for this deployment.",
    },
    { status: 503, headers: { "Cache-Control": "private, no-store" } },
  );
}

export function escrowEndpoint(action: "list" | "create") {
  return async (req: NextRequest) => {
    try {
      if (process.env.NOVO_PROTECTED_CHECKOUT_ENABLED !== "true") {
        return disabledResponse();
      }
      routes ??= configure();
      if (!routes) return disabledResponse();
      return await routes[action](req);
    } catch {
      return NextResponse.json(
        { error: "Protected checkout unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}

export function escrowIdEndpoint(
  action:
    | "get"
    | "accept"
    | "bind"
    | "deployStatus"
    | "prepareDeploy"
    | "submitDeploy"
    | "prepareAction"
    | "submitAction",
) {
  return async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> },
  ) => {
    try {
      if (process.env.NOVO_PROTECTED_CHECKOUT_ENABLED !== "true") {
        return disabledResponse();
      }
      routes ??= configure();
      if (!routes) return disabledResponse();
      const { id } = await context.params;
      return await routes[action](req, id);
    } catch {
      return NextResponse.json(
        { error: "Protected checkout unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}

export function escrowMilestoneEndpoint(
  action: "deliver" | "revision" | "purge",
) {
  return async (
    req: NextRequest,
    context: { params: Promise<{ id: string; index: string }> },
  ) => {
    try {
      if (process.env.NOVO_PROTECTED_CHECKOUT_ENABLED !== "true") {
        return disabledResponse();
      }
      routes ??= configure();
      if (!routes) return disabledResponse();
      const { id, index } = await context.params;
      return await routes[action](req, id, index);
    } catch {
      return NextResponse.json(
        { error: "Protected checkout unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}
