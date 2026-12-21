import { workspaceStore } from "@novo/database";
import { createIdentity, signingKey } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import { authRoutes } from "./auth";
import {
  getServerDb,
  readServerNetwork,
  readServerOrigin,
} from "./server-config";

function configure() {
  const { NOVO_AUTH_SECRET } = process.env;
  if (!NOVO_AUTH_SECRET) throw new Error("Missing configuration");
  const url = readServerOrigin();
  const expectedNetwork = readServerNetwork();
  const identity = createIdentity(
    signingKey(NOVO_AUTH_SECRET),
    url.hostname,
    workspaceStore(getServerDb()),
    expectedNetwork,
  );
  return authRoutes(url.origin, identity, expectedNetwork);
}

let routes: ReturnType<typeof configure> | undefined;

export function endpoint(action: keyof ReturnType<typeof configure>) {
  return async (req: NextRequest) => {
    try {
      routes ??= configure();
      return await routes[action](req);
    } catch {
      return NextResponse.json(
        { error: "Authentication unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}
