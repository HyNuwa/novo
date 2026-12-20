import { localDirectCheckoutStore } from "@novo/database";
import { NextRequest, NextResponse } from "next/server";
import { directRoutes } from "./direct-routes";
import { createTestnetRpc } from "./direct-settlement";

function configure() {
  const { NOVO_ORIGIN, NOVO_LOCAL_DB_PASSWORD } = process.env;
  if (!NOVO_ORIGIN || !NOVO_LOCAL_DB_PASSWORD) {
    throw new Error("Missing configuration");
  }
  const url = new URL(NOVO_ORIGIN);
  const local =
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.origin !== NOVO_ORIGIN || (!local && url.protocol !== "https:")) {
    throw new Error("Invalid origin");
  }
  return directRoutes({
    origin: url.origin,
    rpc: createTestnetRpc(),
    store: localDirectCheckoutStore(
      NOVO_LOCAL_DB_PASSWORD,
      process.env.NOVO_DB_SCHEMA,
    ),
  });
}

let routes: ReturnType<typeof configure> | undefined;

export function directEndpoint(action: keyof ReturnType<typeof configure>) {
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
        { error: "Direct checkout unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}
