import { NextRequest, NextResponse } from "next/server";
import { challengeId, type createIdentity } from "@novo/identity";
import { z } from "zod";
import { STELLAR_TESTNET_PASSPHRASE } from "./network-config";

const wallet = z.object({
  account: z.string().length(56),
  network: z.string().min(1).max(128),
});
const json = (body: object, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

export function authRoutes(
  origin: string,
  auth: ReturnType<typeof createIdentity>,
  expectedNetwork: string = STELLAR_TESTNET_PASSPHRASE,
) {
  const secure = origin.startsWith("https://");
  const prefix = secure ? "__Host-novo-" : "novo-local-";
  const session = prefix + "session";
  const challenge = prefix + "challenge";
  const options = {
    httpOnly: true,
    secure,
    sameSite: "strict" as const,
    path: "/",
  };

  const credentials = (req: NextRequest) =>
    (req.cookies.get(session)?.value ?? "").split(".");
  const endpoints = {
    async challenge(req: NextRequest) {
      const xdr = await auth.createChallenge(wallet.parse(await req.json()));
      const res = json({ xdr });
      res.cookies.set(challenge, challengeId(xdr, expectedNetwork), {
        ...options,
        maxAge: 300,
      });
      return res;
    },

    async verify(req: NextRequest) {
      try {
        const { signedXdr, ...identity } = wallet
          .extend({ signedXdr: z.string().min(1).max(8192) })
          .strict()
          .parse(await req.json());
        if (
          req.cookies.get(challenge)?.value !==
          challengeId(signedXdr, expectedNetwork)
        )
          return json({ error: "Unauthorized" }, 401);
        const { token, accountId } = await auth.verifyChallenge(
          identity,
          signedXdr,
        );
        const res = json({ accountId });
        res.cookies.set(challenge, "", { ...options, maxAge: 0 });
        res.cookies.set(session, token + "." + accountId, {
          ...options,
          maxAge: 3600,
        });
        return res;
      } catch {
        return json({ error: "Unauthorized" }, 401);
      }
    },

    async session(req: NextRequest) {
      const [token, id] = credentials(req);
      if (token && id) {
        const account = req.headers.get("x-novo-account");
        const network = req.headers.get("x-novo-network");
        try {
          const accountId = await auth.authorizeWorkspaceAccess(
            token,
            account && network ? { account, network } : null,
            id,
          );
          return json({ accountId });
        } catch {
          // Deny invalid sessions without disclosing account details.
        }
      }
      const res = json({ error: "Unauthorized" }, 401);
      res.cookies.set(session, "", { ...options, maxAge: 0 });
      return res;
    },

    async logout(req: NextRequest) {
      const [token] = credentials(req);
      if (token) await auth.logout(token);
      const res = json({ signedOut: true });
      for (const name of [session, challenge])
        res.cookies.set(name, "", { ...options, maxAge: 0 });
      return res;
    },
  };

  function guard(handle: (req: NextRequest) => Promise<NextResponse>) {
    return async (req: NextRequest) => {
      const source = req.headers.get("origin");
      if ((source !== null || req.method !== "GET") && source !== origin)
        return json({ error: "Forbidden" }, 403);
      if (
        req.headers.has("sec-fetch-site") &&
        req.headers.get("sec-fetch-site") !== "same-origin"
      )
        return json({ error: "Forbidden" }, 403);
      if (
        req.method === "POST" &&
        req.headers.get("content-type")?.split(";")[0] !== "application/json"
      )
        return json({ error: "Expected JSON" }, 415);
      try {
        return await handle(req);
      } catch {
        return json({ error: "Request failed" }, 400);
      }
    };
  }

  return {
    challenge: guard(endpoints.challenge),
    verify: guard(endpoints.verify),
    session: guard(endpoints.session),
    logout: guard(endpoints.logout),
  };
}
