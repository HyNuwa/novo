import { describe, expect, test } from "vitest";
import { NextRequest } from "next/server";
import { wallet } from "../../../packages/identity/test/wallet";
import { testStore } from "../../../packages/database/test/fixture.mjs";
import { createIdentity } from "@novo/identity";
import { authRoutes } from "../lib/auth";

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "Testnet sign-in endpoints",
  () => {
    const origin = "https://novo.test";
    const alice = wallet();
    const { account, network } = alice;
    const { store } = testStore();
    const api = authRoutes(
      origin,
      createIdentity(wallet().key, "novo.test", store),
    );

    function request(action, body, cookie = "", extra = {}) {
      return new NextRequest(origin + "/api/auth/" + action, {
        method: action === "session" ? "GET" : "POST",
        headers: {
          origin,
          cookie,
          "content-type": "application/json",
          ...extra,
        },
        body: JSON.stringify(body),
      });
    }

    test("challenge alone never sets a session", async () => {
      const res = await api.challenge(
        request("challenge", { account, network }),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect((await res.json()).xdr).toBeTruthy();
      expect(res.cookies.getAll().map((c) => c.name)).toEqual([
        "__Host-novo-challenge",
      ]);
    });

    async function challenge() {
      const res = await api.challenge(
        request("challenge", { account, network }),
      );
      const { xdr } = await res.json();
      return {
        body: { account, network, signedXdr: alice.sign(xdr) },
        proof: res.cookies.get("__Host-novo-challenge").value,
      };
    }

    async function login() {
      const { body, proof } = await challenge();
      return api.verify(
        request("verify", body, "__Host-novo-challenge=" + proof),
      );
    }

    test("verification requires the issuing browser and exposes no token to scripts", async () => {
      const { body, proof } = await challenge();
      expect((await api.verify(request("verify", body))).status).toBe(401);
      const verify = () =>
        api.verify(request("verify", body, "__Host-novo-challenge=" + proof));
      const res = await verify();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ accountId: expect.any(String) });
      expect(res.cookies.get("__Host-novo-session")).toMatchObject({
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        path: "/",
        maxAge: 3600,
      });
      expect((await verify()).status).toBe(401);
    });

    const sessionCookie = (res) =>
      "__Host-novo-session=" + res.cookies.get("__Host-novo-session").value;
    const read = (cookie, extra = {}) =>
      api.session(
        request("session", undefined, cookie, {
          "x-novo-account": account,
          "x-novo-network": network,
          ...extra,
        }),
      );

    test("session returns the owner until a wallet or network switch", async () => {
      expect((await read("")).status).toBe(401);
      for (const change of [
        { "x-novo-account": wallet().account },
        { "x-novo-network": "Mainnet" },
      ]) {
        const loginResponse = await login();
        const cookie = sessionCookie(loginResponse);
        const active = await read(cookie);
        expect(active.status).toBe(200);
        expect(await active.json()).toEqual(await loginResponse.json());
        expect(active.headers.get("cache-control")).toContain("no-store");
        expect((await read(cookie, change)).status).toBe(401);
        expect((await read(cookie)).status).toBe(401);
      }
    });

    test("logout clears both cookies and revokes the server session", async () => {
      const cookie = sessionCookie(await login());
      const res = await api.logout(request("logout", {}, cookie));
      expect(res.status).toBe(200);
      expect(res.cookies.getAll().map((c) => c.maxAge)).toEqual([0, 0]);
      expect((await read(cookie)).status).toBe(401);
    });

    test("untrusted origins and invalid challenges fail closed", async () => {
      const cookie = sessionCookie(await login());
      for (const action of ["challenge", "verify", "logout", "session"]) {
        const res = await api[action](
          request(
            action,
            action === "session" ? undefined : { account, network },
            cookie,
            { origin: "https://evil.test" },
          ),
        );
        expect(res.status).toBe(403);
      }
      expect((await read(cookie)).status).toBe(200);
      for (const body of [
        { account, network: "mainnet" },
        { account: "bad", network },
      ]) {
        const res = await api.challenge(request("challenge", body));
        expect(res.status).toBe(400);
        expect(res.cookies.getAll()).toEqual([]);
      }
    });
  },
);
