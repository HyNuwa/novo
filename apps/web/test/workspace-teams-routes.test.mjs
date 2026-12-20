import { describe, expect, test } from "vitest";
import { createIdentity } from "@novo/identity";
import { Keypair } from "@stellar/stellar-sdk";
import { NextRequest } from "next/server";
import { wallet as makeWallet } from "../../../packages/identity/test/wallet";
import { testStore } from "../../../packages/database/test/fixture.mjs";
import { authRoutes } from "../lib/auth";
import { workspaceTeamsRoutes } from "../lib/workspace-teams-routes";

const ORIGIN = "https://novo.test";
const HOST = "novo.test";

function makeReq(
  url,
  { method = "GET", cookie = "", identity, origin = ORIGIN, body } = {},
) {
  const headers = new Headers();
  if (origin !== null) headers.set("origin", origin);
  headers.set("sec-fetch-site", "same-origin");
  if (cookie) headers.set("cookie", cookie);
  if (identity) {
    headers.set("x-novo-account", identity.account);
    headers.set("x-novo-network", identity.network);
  }
  if (body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "workspaceTeamsRoutes",
  () => {
    const { store, teams } = testStore();
    const signer = makeWallet();
    const auth = createIdentity(signer.key, HOST, store);
    const authApi = authRoutes(ORIGIN, auth);
    const routes = workspaceTeamsRoutes({ origin: ORIGIN, auth, teams });

    async function signIn(w) {
      const ch = await authApi.challenge(
        makeReq(`${ORIGIN}/api/auth/challenge`, {
          method: "POST",
          body: { account: w.account, network: w.network },
        }),
      );
      const { xdr: cx } = await ch.json();
      const proof = ch.cookies.get("__Host-novo-challenge").value;
      const v = await authApi.verify(
        makeReq(`${ORIGIN}/api/auth/verify`, {
          method: "POST",
          cookie: `__Host-novo-challenge=${proof}`,
          body: {
            account: w.account,
            network: w.network,
            signedXdr: w.sign(cx),
          },
        }),
      );
      return {
        identity: { account: w.account, network: w.network },
        cookie: `__Host-novo-session=${v.cookies.get("__Host-novo-session").value}`,
      };
    }

    test("enforces auth, origin, owner isolation, CRUD and archive lifecycle", async () => {
      const creatorA = makeWallet();
      const creatorB = makeWallet();
      const partner = Keypair.random().publicKey();

      const unauth = await routes.list(
        makeReq(`${ORIGIN}/api/workspace/teams`),
      );
      expect(unauth.status).toBe(401);

      const sessionA = await signIn(creatorA);
      const sessionB = await signIn(creatorB);

      const badOrigin = await routes.list(
        makeReq(`${ORIGIN}/api/workspace/teams`, {
          origin: "https://evil.example",
          cookie: sessionA.cookie,
          identity: sessionA.identity,
        }),
      );
      expect(badOrigin.status).toBe(403);

      // Creator A saves a 70/30 team
      const createdRes = await routes.create(
        makeReq(`${ORIGIN}/api/workspace/teams`, {
          method: "POST",
          cookie: sessionA.cookie,
          identity: sessionA.identity,
          body: {
            name: "Studio 70/30",
            recipients: [
              {
                address: creatorA.account,
                bps: 7000,
                label: "Lead Designer",
              },
              {
                address: partner,
                bps: 3000,
                label: "Motion Partner",
              },
            ],
          },
        }),
      );
      expect(createdRes.status).toBe(201);
      const { team } = await createdRes.json();
      expect(team.name).toBe("Studio 70/30");
      expect(team.recipients).toHaveLength(2);

      // Creator B cannot view, edit, or archive Creator A's team
      expect(
        (
          await routes.get(
            makeReq(`${ORIGIN}/api/workspace/teams/${team.id}`, {
              cookie: sessionB.cookie,
              identity: sessionB.identity,
            }),
            team.id,
          )
        ).status,
      ).toBe(404);

      expect(
        (
          await routes.update(
            makeReq(`${ORIGIN}/api/workspace/teams/${team.id}`, {
              method: "PATCH",
              cookie: sessionB.cookie,
              identity: sessionB.identity,
              body: {
                name: "Tampered",
                recipients: [{ address: creatorB.account, bps: 10_000 }],
              },
            }),
            team.id,
          )
        ).status,
      ).toBe(404);

      expect(
        (
          await routes.archive(
            makeReq(`${ORIGIN}/api/workspace/teams/${team.id}`, {
              method: "DELETE",
              cookie: sessionB.cookie,
              identity: sessionB.identity,
            }),
            team.id,
          )
        ).status,
      ).toBe(404);

      // Creator A edits and archives team
      const patched = await routes.update(
        makeReq(`${ORIGIN}/api/workspace/teams/${team.id}`, {
          method: "PATCH",
          cookie: sessionA.cookie,
          identity: sessionA.identity,
          body: {
            name: "Studio 60/40",
            recipients: [
              { address: creatorA.account, bps: 6000, label: "Lead" },
              { address: partner, bps: 4000, label: "Motion" },
            ],
          },
        }),
        team.id,
      );
      expect(patched.status).toBe(200);
      expect((await patched.json()).team.name).toBe("Studio 60/40");

      const archived = await routes.archive(
        makeReq(`${ORIGIN}/api/workspace/teams/${team.id}`, {
          method: "DELETE",
          cookie: sessionA.cookie,
          identity: sessionA.identity,
        }),
        team.id,
      );
      expect(archived.status).toBe(200);

      const listAfter = await routes.list(
        makeReq(`${ORIGIN}/api/workspace/teams`, {
          cookie: sessionA.cookie,
          identity: sessionA.identity,
        }),
      );
      expect((await listAfter.json()).teams).toEqual([]);
    });
  },
);
