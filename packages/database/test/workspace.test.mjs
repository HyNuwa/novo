import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { wallet } from "../../identity/test/wallet";
import { createIdentity } from "@novo/identity";
import { workspaceStore } from "../src/index";

const password = process.env.NOVO_LOCAL_DB_PASSWORD;
describe.skipIf(!password)("workspace identity on local PostgreSQL", () => {
  const schema = "test_" + crypto.randomUUID().replaceAll("-", "");
  const config = {
    host: "127.0.0.1",
    port: 55432,
    database: "novo",
    username: "novo",
    password,
  };
  const admin = postgres({ ...config, max: 1 });
  const pg = postgres({
    ...config,
    connection: { options: "-c search_path=" + schema },
  });
  const server = wallet(),
    alice = wallet(),
    bob = wallet();
  let auth;
  let created = false;

  beforeAll(async () => {
    await admin`create schema ${admin(schema)}`;
    created = true;
    const [active] = await pg`select current_schema() as name`;
    if (active.name !== schema) throw new Error("Expected isolated schema");
    const ddl = await readFile(
      new URL("../sql/001_identity.sql", import.meta.url),
      "utf8",
    );
    await pg.unsafe(ddl);
    auth = createIdentity(server.key, "novo.test", workspaceStore(pg));
  });
  afterAll(async () => {
    await pg.end();
    if (created) await admin`drop schema ${admin(schema)} cascade`;
    await admin.end();
  });

  async function login(user = alice) {
    const xdr = await auth.createChallenge(user);
    return auth.verifyChallenge(user, user.sign(xdr));
  }

  test("returning creators receive the same private workspace but a fresh session", async () => {
    const first = await login();
    const next = await login();
    expect(next.accountId).toBe(first.accountId);
    expect(next.accountId).not.toBe(alice.account);
    expect(next.token).not.toBe(first.token);
  });

  test("a session grants access only to its owner, never to a caller-supplied role", async () => {
    const a = await login(),
      b = await login(bob);
    expect(
      await auth.authorizeWorkspaceAccess(a.token, alice, a.accountId),
    ).toBe(a.accountId);
    await expect(
      auth.authorizeWorkspaceAccess(
        a.token,
        { ...alice, role: "admin" },
        b.accountId,
      ),
    ).rejects.toThrow("Access denied");
    await expect(
      auth.authorizeWorkspaceAccess("connected-only", alice, a.accountId),
    ).rejects.toThrow("Access denied");
  });

  test("network change, account change, disconnect and logout revoke access permanently", async () => {
    for (const changed of [
      { ...alice, network: "mainnet" },
      bob,
      null,
      "logout",
    ]) {
      const { token, accountId } = await login();
      if (changed === "logout") await auth.logout(token);
      else
        await expect(
          auth.authorizeWorkspaceAccess(token, changed, accountId),
        ).rejects.toThrow("Access denied");
      await expect(
        auth.authorizeWorkspaceAccess(token, alice, accountId),
      ).rejects.toThrow("Access denied");
    }
  });

  test("concurrent copies of a challenge produce exactly one session", async () => {
    const signed = alice.sign(await auth.createChallenge(alice));
    const attempts = await Promise.allSettled([
      auth.verifyChallenge(alice, signed),
      auth.verifyChallenge(alice, signed),
    ]);
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    await expect(auth.verifyChallenge(alice, signed)).rejects.toThrow(
      "Invalid challenge",
    );
  });

  test("server signature alone, wrong signer, account, domain or network cannot sign in", async () => {
    const xdr = await auth.createChallenge(alice);
    const other = createIdentity(server.key, "other.test", workspaceStore(pg));
    const wrong = { ...alice, network: "mainnet" };
    await expect(auth.createChallenge(wrong)).rejects.toThrow(
      "Testnet required",
    );
    await expect(auth.verifyChallenge(wrong, alice.sign(xdr))).rejects.toThrow(
      "Testnet required",
    );
    await expect(auth.verifyChallenge(alice, xdr)).rejects.toThrow();
    await expect(auth.verifyChallenge(alice, bob.sign(xdr))).rejects.toThrow();
    await expect(auth.verifyChallenge(bob, alice.sign(xdr))).rejects.toThrow();
    await expect(
      auth.verifyChallenge(alice, alice.sign(xdr, "mainnet")),
    ).rejects.toThrow();
    await expect(
      other.verifyChallenge(alice, alice.sign(xdr)),
    ).rejects.toThrow();
  });

  test("expired challenges and sessions are not usable", async () => {
    const signed = alice.sign(await auth.createChallenge(alice));
    await pg`update login_challenges set expires_at = now()`;
    await expect(auth.verifyChallenge(alice, signed)).rejects.toThrow(
      "Invalid challenge",
    );
    const { token, accountId } = await login();
    await pg`update workspace_sessions set expires_at = now()`;
    await expect(
      auth.authorizeWorkspaceAccess(token, alice, accountId),
    ).rejects.toThrow("Access denied");
  });

  test("a session cannot cross authentication domains", async () => {
    const { token, accountId } = await login();
    const other = createIdentity(server.key, "other.test", workspaceStore(pg));
    await expect(
      other.authorizeWorkspaceAccess(token, alice, accountId),
    ).rejects.toThrow("Access denied");
  });
});
