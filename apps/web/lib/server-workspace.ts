import { directCheckoutStore, workspaceStore } from "@novo/database";
import { createIdentity, signingKey } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import { createTestnetRpc } from "./direct-settlement";
import {
  getServerDb,
  readServerNetwork,
  readServerOrigin,
} from "./server-config";
import { workspaceLinksRoutes } from "./workspace-links-routes";

function configure() {
  const { NOVO_AUTH_SECRET } = process.env;
  if (!NOVO_AUTH_SECRET) {
    throw new Error("Missing configuration");
  }
  const url = readServerOrigin();
  const db = getServerDb();
  return workspaceLinksRoutes({
    origin: url.origin,
    auth: createIdentity(
      signingKey(NOVO_AUTH_SECRET),
      url.hostname,
      workspaceStore(db),
      readServerNetwork(),
    ),
    rpc: createTestnetRpc(),
    store: directCheckoutStore(db),
  });
}

let routes: ReturnType<typeof configure> | undefined;

export function workspaceEndpoint(action: keyof ReturnType<typeof configure>) {
  return async (req: NextRequest) => {
    try {
      routes ??= configure();
      return await routes[action](req);
    } catch {
      return NextResponse.json(
        { error: "Workspace unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}
