import { localProtectedEscrowStore, localWorkspaceStore } from "@novo/database";
import { createIdentity, signingKey } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import { createTestnetEscrowRpc } from "./protected-escrow";
import { protectedEscrowRoutes } from "./protected-routes";

function configure() {
  const enabled = process.env.NOVO_PROTECTED_CHECKOUT_ENABLED === "true";
  const { NOVO_ORIGIN, NOVO_AUTH_SECRET, NOVO_LOCAL_DB_PASSWORD } = process.env;
  if (!enabled) {
    return null;
  }
  if (!NOVO_ORIGIN || !NOVO_AUTH_SECRET || !NOVO_LOCAL_DB_PASSWORD) {
    throw new Error("Missing configuration");
  }
  const url = new URL(NOVO_ORIGIN);
  const local =
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.origin !== NOVO_ORIGIN || (!local && url.protocol !== "https:")) {
    throw new Error("Invalid origin");
  }
  const schema = process.env.NOVO_DB_SCHEMA;
  const defaultFeeAddress = process.env.NOVO_TESTNET_ESCROW_FEE_ADDRESS;
  return protectedEscrowRoutes({
    origin: url.origin,
    enabled: true,
    auth: createIdentity(
      signingKey(NOVO_AUTH_SECRET),
      url.hostname,
      localWorkspaceStore(NOVO_LOCAL_DB_PASSWORD, schema),
    ),
    rpc: createTestnetEscrowRpc(),
    escrow: localProtectedEscrowStore(NOVO_LOCAL_DB_PASSWORD, schema),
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
