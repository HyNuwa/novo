import {
  Keypair,
  Networks,
  StrKey,
  Transaction,
  WebAuth,
} from "@stellar/stellar-sdk";

export const signingKey = (secret: string) => Keypair.fromSecret(secret);

export function resolveStellarNetwork(raw?: string): string {
  const mode = raw?.trim().toLowerCase();
  if (!mode || mode === "testnet") return Networks.TESTNET;
  if (mode === "mainnet" || mode === "public") return Networks.PUBLIC;
  throw new Error("Invalid Stellar network");
}

export function challengeId(
  xdr: string,
  expectedNetwork: string = Networks.TESTNET,
) {
  return hex(new Transaction(xdr, expectedNetwork).hash());
}

export function assertNetwork(
  network: string,
  expectedNetwork: string = Networks.TESTNET,
) {
  if (network !== expectedNetwork) {
    throw new Error(
      expectedNetwork === Networks.PUBLIC
        ? "Mainnet required"
        : "Testnet required",
    );
  }
}

type Wallet = { account: string; network: string };

// The browser must not ask for a signature on arbitrary server-supplied XDR.
export function validateSignIn(
  xdr: string,
  wallet: Wallet,
  signer: string,
  domain: string,
  expectedNetwork: string = Networks.TESTNET,
) {
  assertNetwork(wallet.network, expectedNetwork);
  const { tx, clientAccountID } = WebAuth.readChallengeTx(
    xdr,
    signer,
    wallet.network,
    domain,
    domain,
  );
  const op = tx.operations[1];
  const now = Math.floor(Date.now() / 1000);
  if (
    clientAccountID !== wallet.account ||
    tx.memo.type !== "none" ||
    tx.operations.length !== 2 ||
    op?.type !== "manageData" ||
    op.name !== "web_auth_domain" ||
    tx.signatures.length !== 1 ||
    !tx.timeBounds ||
    Number(tx.timeBounds.minTime) > now ||
    Number(tx.timeBounds.maxTime) <= now ||
    Number(tx.timeBounds.maxTime) - Number(tx.timeBounds.minTime) > 300
  )
    throw new Error("Unexpected sign-in challenge");
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface WorkspaceStore {
  revoke(sessionHash: string): Promise<void>;
  session(sessionHash: string): Promise<(Wallet & { id: string }) | undefined>;
  issue(digest: string, expires: number): Promise<void>;
  redeem(digest: string, wallet: Wallet, sessionHash: string): Promise<string>;
}

export function createIdentity(
  server: Keypair,
  domain: string,
  store: WorkspaceStore,
  expectedNetwork: string = Networks.TESTNET,
) {
  const signer = server.publicKey();
  async function sessionHash(token: string) {
    if (typeof token !== "string" || !token) throw new Error("Access denied");
    const input = new TextEncoder().encode(
      JSON.stringify([signer, domain, token]),
    );
    return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", input)));
  }
  return {
    async createChallenge({ account, network }: Wallet) {
      assertNetwork(network, expectedNetwork);
      if (!StrKey.isValidEd25519PublicKey(account) || account === signer)
        throw new Error("Invalid wallet");
      const xdr = WebAuth.buildChallengeTx(
        server,
        account,
        domain,
        300,
        network,
        domain,
      );
      const tx = new Transaction(xdr, network);
      await store.issue(hex(tx.hash()), Number(tx.timeBounds!.maxTime));
      return xdr;
    },

    async verifyChallenge({ account, network }: Wallet, signed: string) {
      assertNetwork(network, expectedNetwork);
      const { tx, clientAccountID } = WebAuth.readChallengeTx(
        signed,
        signer,
        network,
        domain,
        domain,
      );
      if (clientAccountID !== account) throw new Error("Wrong wallet");
      WebAuth.verifyChallengeTxSigners(
        signed,
        signer,
        network,
        [account],
        domain,
        domain,
      );
      const token = crypto.randomUUID() + crypto.randomUUID();
      const accountId = await store.redeem(
        hex(tx.hash()),
        { account, network },
        await sessionHash(token),
      );
      return { accountId, token };
    },

    logout: async (token: string) => store.revoke(await sessionHash(token)),

    async authorizeWorkspaceAccess(
      token: string,
      wallet: Wallet | null,
      workspaceId: string,
    ) {
      const digest = await sessionHash(token);
      const session = await store.session(digest);
      if (
        session &&
        (!wallet ||
          session.account !== wallet.account ||
          session.network !== wallet.network ||
          wallet.network !== expectedNetwork)
      ) {
        await store.revoke(digest);
        throw new Error("Access denied");
      }
      if (!session || session.id !== workspaceId)
        throw new Error("Access denied");
      return session.id;
    },
  };
}
