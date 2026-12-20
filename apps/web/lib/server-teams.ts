import { localSavedTeamsStore, localWorkspaceStore } from "@novo/database";
import { createIdentity, signingKey } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import { workspaceTeamsRoutes } from "./workspace-teams-routes";

function configure() {
  const { NOVO_ORIGIN, NOVO_AUTH_SECRET, NOVO_LOCAL_DB_PASSWORD } = process.env;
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
  return workspaceTeamsRoutes({
    origin: url.origin,
    auth: createIdentity(
      signingKey(NOVO_AUTH_SECRET),
      url.hostname,
      localWorkspaceStore(NOVO_LOCAL_DB_PASSWORD, schema),
    ),
    teams: localSavedTeamsStore(NOVO_LOCAL_DB_PASSWORD, schema),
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
