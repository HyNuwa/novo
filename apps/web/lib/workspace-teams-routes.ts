import type { SavedTeamRecipient, SavedTeamsStore } from "@novo/database";
import type { createIdentity } from "@novo/identity";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STELLAR_PUB_RE = /^G[A-Z2-7]{55}$/;

const recipientSchema = z
  .object({
    address: z.string().regex(STELLAR_PUB_RE),
    bps: z.number().int().min(1).max(10_000),
    label: z.string().trim().max(60).optional(),
  })
  .strict();

const teamBodySchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    recipients: z.array(recipientSchema).min(1).max(16),
  })
  .strict();

function json(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function toRecipients(
  raw: z.infer<typeof recipientSchema>[],
): SavedTeamRecipient[] {
  return raw.map((r) => {
    const item: SavedTeamRecipient = { address: r.address, bps: r.bps };
    if (r.label && r.label.trim()) item.label = r.label.trim();
    return item;
  });
}

export function workspaceTeamsRoutes(deps: {
  origin: string;
  auth: ReturnType<typeof createIdentity>;
  teams: SavedTeamsStore;
}) {
  const secure = deps.origin.startsWith("https://");
  const sessionCookie = (secure ? "__Host-novo-" : "novo-local-") + "session";
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: "strict" as const,
    path: "/",
  };

  async function requireSession(req: NextRequest) {
    const rawCookie = req.cookies.get(sessionCookie)?.value ?? "";
    const [token, id] = rawCookie.split(".");
    const account = req.headers.get("x-novo-account");
    const network = req.headers.get("x-novo-network");
    if (!token || !id || !account || !network) return null;
    try {
      const ownerId = await deps.auth.authorizeWorkspaceAccess(
        token,
        { account, network },
        id,
      );
      return { ownerId, account, network };
    } catch {
      return null;
    }
  }

  function unauthorized() {
    const res = json({ error: "Unauthorized" }, 401);
    res.cookies.set(sessionCookie, "", { ...cookieOptions, maxAge: 0 });
    return res;
  }

  function guard<TArgs extends unknown[]>(
    handle: (
      req: NextRequest,
      session: { ownerId: string; account: string; network: string },
      ...args: TArgs
    ) => Promise<NextResponse>,
  ) {
    return async (req: NextRequest, ...args: TArgs) => {
      const source = req.headers.get("origin");
      if ((source !== null || req.method !== "GET") && source !== deps.origin) {
        return json({ error: "Forbidden" }, 403);
      }
      if (
        req.headers.has("sec-fetch-site") &&
        req.headers.get("sec-fetch-site") !== "same-origin"
      ) {
        return json({ error: "Forbidden" }, 403);
      }
      if (
        (req.method === "POST" || req.method === "PATCH") &&
        req.headers.get("content-type")?.split(";")[0] !== "application/json"
      ) {
        return json({ error: "Expected JSON" }, 415);
      }
      const session = await requireSession(req);
      if (!session) return unauthorized();
      try {
        return await handle(req, session, ...args);
      } catch (error) {
        if (error instanceof z.ZodError) {
          return json({ error: "Invalid team payload" }, 400);
        }
        const message =
          error instanceof Error ? error.message : "Request failed";
        if (
          /Team name|1 to 16|valid Stellar|Duplicate|share must|100%|label/i.test(
            message,
          )
        ) {
          return json({ error: message }, 400);
        }
        return json({ error: "Teams unavailable" }, 503);
      }
    };
  }

  return {
    list: guard(async (_req, session) => {
      const teams = await deps.teams.listActive(
        session.network,
        session.ownerId,
      );
      return json({ teams });
    }),

    create: guard(async (req, session) => {
      const parsed = teamBodySchema.parse(await req.json());
      const team = await deps.teams.create({
        network: session.network,
        ownerId: session.ownerId,
        name: parsed.name,
        recipients: toRecipients(parsed.recipients),
      });
      return json({ team }, 201);
    }),

    get: guard(async (_req, session, rawId: string) => {
      if (!UUID_RE.test(rawId)) {
        return json({ error: "Invalid team ID" }, 400);
      }
      const team = await deps.teams.getForOwner(
        session.network,
        session.ownerId,
        rawId,
      );
      if (!team) {
        return json({ error: "Team not found" }, 404);
      }
      return json({ team });
    }),

    update: guard(async (req, session, rawId: string) => {
      if (!UUID_RE.test(rawId)) {
        return json({ error: "Invalid team ID" }, 400);
      }
      const parsed = teamBodySchema.parse(await req.json());
      const team = await deps.teams.update({
        network: session.network,
        ownerId: session.ownerId,
        teamId: rawId,
        name: parsed.name,
        recipients: toRecipients(parsed.recipients),
      });
      if (!team) {
        return json({ error: "Team not found" }, 404);
      }
      return json({ team });
    }),

    archive: guard(async (_req, session, rawId: string) => {
      if (!UUID_RE.test(rawId)) {
        return json({ error: "Invalid team ID" }, 400);
      }
      const archived = await deps.teams.archive(
        session.network,
        session.ownerId,
        rawId,
      );
      if (!archived) {
        return json({ error: "Team not found" }, 404);
      }
      return json({ archived: true, id: rawId });
    }),
  };
}
