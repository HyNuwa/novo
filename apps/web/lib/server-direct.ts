import { directCheckoutStore } from "@novo/database";
import { NextRequest, NextResponse } from "next/server";
import { directRoutes } from "./direct-routes";
import { createTestnetRpc } from "./direct-settlement";
import { getServerDb, readServerOrigin } from "./server-config";

function configure() {
  const url = readServerOrigin();
  return directRoutes({
    origin: url.origin,
    rpc: createTestnetRpc(),
    store: directCheckoutStore(getServerDb()),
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
