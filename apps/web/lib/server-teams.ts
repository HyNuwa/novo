import { savedTeamsStore, workspaceStore } from "@novo/database";
import { createIdentity, signingKey } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import {
  getServerDb,
  readServerNetwork,
  readServerOrigin,
} from "./server-config";
import { workspaceTeamsRoutes } from "./workspace-teams-routes";

function configure() {
  const { NOVO_AUTH_SECRET } = process.env;
  if (!NOVO_AUTH_SECRET) {
    throw new Error("Missing configuration");
  }
  const url = readServerOrigin();
  const db = getServerDb();
  return workspaceTeamsRoutes({
    origin: url.origin,
    auth: createIdentity(
      signingKey(NOVO_AUTH_SECRET),
      url.hostname,
      workspaceStore(db),
      readServerNetwork(),
    ),
    teams: savedTeamsStore(db),
  });
}

let routes: ReturnType<typeof configure> | undefined;

export function teamsCollectionEndpoint(action: "list" | "create") {
  return async (req: NextRequest) => {
    try {
      routes ??= configure();
      return await routes[action](req);
    } catch {
      return NextResponse.json(
        { error: "Teams unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}

export function teamsItemEndpoint(action: "get" | "update" | "archive") {
  return async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> },
  ) => {
    try {
      routes ??= configure();
      const { id } = await context.params;
      return await routes[action](req, id);
    } catch {
      return NextResponse.json(
        { error: "Teams unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}
