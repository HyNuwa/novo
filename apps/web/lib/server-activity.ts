import { reconciliationStore, workspaceStore } from "@novo/database";
import { createIdentity, signingKey } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import {
  getServerDb,
  readServerNetwork,
  readServerOrigin,
} from "./server-config";
import { workspaceActivityRoutes } from "./workspace-activity-routes";

function configure() {
  const { NOVO_AUTH_SECRET } = process.env;
  if (!NOVO_AUTH_SECRET) {
    throw new Error("Missing configuration");
  }
  const url = readServerOrigin();
  const db = getServerDb();
  return workspaceActivityRoutes({
    origin: url.origin,
    auth: createIdentity(
      signingKey(NOVO_AUTH_SECRET),
      url.hostname,
      workspaceStore(db),
      readServerNetwork(),
    ),
    reconciliation: reconciliationStore(db),
  });
}

let routes: ReturnType<typeof configure> | undefined;

export function activityEndpoint(action: "activity" | "notifications") {
  return async (req: NextRequest) => {
    try {
      routes ??= configure();
      return await routes[action](req);
    } catch {
      return NextResponse.json(
        { error: "Activity unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}

export function notificationReadEndpoint() {
  return async (
    req: NextRequest,
    context: { params: Promise<{ id: string }> },
  ) => {
    try {
      routes ??= configure();
      const { id } = await context.params;
      return await routes.markRead(req, id);
    } catch {
      return NextResponse.json(
        { error: "Notifications unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}
