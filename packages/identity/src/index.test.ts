import { Keypair, Networks, WebAuth } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import {
  assertNetwork,
  challengeId,
  createIdentity,
  resolveStellarNetwork,
  validateSignIn,
} from "./index";

test("only the full Testnet passphrase is accepted by default", () => {
  expect(() => assertNetwork(Networks.TESTNET)).not.toThrow();
  for (const network of [Networks.PUBLIC, "", "testnet"]) {
    expect(() => assertNetwork(network)).toThrow("Testnet required");
  }
});

test("resolveStellarNetwork maps testnet and mainnet aliases strictly", () => {
  expect(resolveStellarNetwork(undefined)).toBe(Networks.TESTNET);
  expect(resolveStellarNetwork("")).toBe(Networks.TESTNET);
  expect(resolveStellarNetwork("testnet")).toBe(Networks.TESTNET);
  expect(resolveStellarNetwork("MAINNET")).toBe(Networks.PUBLIC);
  expect(resolveStellarNetwork("public")).toBe(Networks.PUBLIC);
  expect(() => resolveStellarNetwork("futurenet")).toThrow(
    "Invalid Stellar network",
  );
});

test("mainnet mode enforces Public Global passphrase across auth helpers", async () => {
  expect(() => assertNetwork(Networks.PUBLIC, Networks.PUBLIC)).not.toThrow();
  expect(() => assertNetwork(Networks.TESTNET, Networks.PUBLIC)).toThrow(
    "Mainnet required",
  );

  const server = Keypair.random();
  const user = Keypair.random();
  const domain = "novo.example.com";
  const challenges = new Map<string, number>();
  const sessions = new Map<
    string,
    { id: string; account: string; network: string }
  >();
  const store = {
    async issue(digest: string, expires: number) {
      challenges.set(digest, expires);
    },
    async redeem(
      digest: string,
      wallet: { account: string; network: string },
      sessionHash: string,
    ) {
      if (!challenges.delete(digest)) throw new Error("Invalid challenge");
      sessions.set(sessionHash, { id: "ws-1", ...wallet });
      return "ws-1";
    },
    async session(sessionHash: string) {
      return sessions.get(sessionHash);
    },
    async revoke(sessionHash: string) {
      sessions.delete(sessionHash);
    },
  };

  const identity = createIdentity(server, domain, store, Networks.PUBLIC);
  await expect(
    identity.createChallenge({
      account: user.publicKey(),
      network: Networks.TESTNET,
    }),
  ).rejects.toThrow("Mainnet required");

  const xdr = await identity.createChallenge({
    account: user.publicKey(),
    network: Networks.PUBLIC,
  });
  expect(challengeId(xdr, Networks.PUBLIC)).toMatch(/^[0-9a-f]{64}$/);
  expect(() =>
    validateSignIn(
      xdr,
      { account: user.publicKey(), network: Networks.PUBLIC },
      server.publicKey(),
      domain,
      Networks.PUBLIC,
    ),
  ).not.toThrow();

  const tx = WebAuth.readChallengeTx(
    xdr,
    server.publicKey(),
    Networks.PUBLIC,
    domain,
    domain,
  ).tx;
  tx.sign(user);
  const { accountId, token } = await identity.verifyChallenge(
    { account: user.publicKey(), network: Networks.PUBLIC },
    tx.toXDR(),
  );
  expect(accountId).toBe("ws-1");
  expect(
    await identity.authorizeWorkspaceAccess(
      token,
      { account: user.publicKey(), network: Networks.PUBLIC },
      "ws-1",
    ),
  ).toBe("ws-1");
});
