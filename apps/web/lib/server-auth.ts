import { localWorkspaceStore } from "@novo/database";
import { createIdentity, signingKey } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import { authRoutes } from "./auth";

function configure() {
  const { NOVO_ORIGIN, NOVO_AUTH_SECRET, NOVO_LOCAL_DB_PASSWORD } = process.env;
  if (!NOVO_ORIGIN || !NOVO_AUTH_SECRET || !NOVO_LOCAL_DB_PASSWORD)
    throw new Error("Missing configuration");
  const url = new URL(NOVO_ORIGIN);
  const local =
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.origin !== NOVO_ORIGIN || (!local && url.protocol !== "https:"))
    throw new Error("Invalid origin");
  const identity = createIdentity(
    signingKey(NOVO_AUTH_SECRET),
    url.hostname,
    localWorkspaceStore(NOVO_LOCAL_DB_PASSWORD, process.env.NOVO_DB_SCHEMA),
  );
  return authRoutes(url.origin, identity);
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
