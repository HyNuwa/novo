import { assertNetwork, validateSignIn } from "@novo/identity";
import {
  getExpectedNetworkPassphrase,
  getNetworkDisplayName,
} from "./network-config";

export type Identity = { account: string; network: string };
type Provider = {
  read: () => Promise<Identity>;
  sign: (xdr: string) => Promise<string>;
};
type RequestAuth = (
  action: "challenge" | "verify" | "session",
  data: Identity & { signedXdr?: string },
) => Promise<{ xdr?: string; accountId?: string }>;

// Extensions may leave a prompt unresolved after the user closes our dialog.
// Ignore late wallet responses, but always serialize server writes with logout.
function walletReply<T>(reply: Promise<T>, signal?: AbortSignal) {
  if (!signal) return reply;
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    reply
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", cancel));
    if (signal.aborted) cancel();
  });
}

export async function connect(signal: AbortSignal) {
  const { VarialModule } =
    await import("@creit.tech/stellar-wallets-kit/modules/varial");
  const module = new VarialModule();
  if (!(await walletReply(module.isAvailable(), signal)))
    throw new Error("Install or unlock Varial (Freighter) on desktop.");
  signal.throwIfAborted();
  const { address } = await walletReply(module.getAddress({}), signal);
  async function read() {
    const { address: account } = await module.getAddress({
      skipRequestAccess: true,
    });
    const { networkPassphrase: network } = await module.getNetwork();
    return { account, network };
  }
  const identity = await walletReply(read(), signal);
  if (identity.account !== address)
    throw new Error("Wallet changed. Reconnect.");
  try {
    assertNetwork(identity.network, getExpectedNetworkPassphrase());
  } catch {
    throw new Error(
      `Switch your wallet to ${getNetworkDisplayName()} and reconnect.`,
    );
  }
  return {
    identity,
    read,
    async sign(xdr: string) {
      const result = await module.signTransaction(xdr, {
        address,
        networkPassphrase: identity.network,
      });
      if (
        !result.signedTxXdr ||
        (result.signerAddress && result.signerAddress !== address)
      )
        throw new Error("Not signed");
      return result.signedTxXdr;
    },
  };
}

const request: RequestAuth = async (action, data) => {
  const response = await fetch("/api/auth/" + action, {
    cache: "no-store",
    redirect: "error",
    ...(action === "session"
      ? {
          headers: {
            "X-Novo-Account": data.account,
            "X-Novo-Network": data.network,
          },
        }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }),
  });
  if (!response.ok) throw new Error("Authorization failed");
  return response.json();
};

export async function login(
  provider: Provider,
  identity: Identity,
  signer: string,
  domain: string,
  send = request,
  signal?: AbortSignal,
  expectedNetwork = getExpectedNetworkPassphrase(),
) {
  async function live() {
    signal?.throwIfAborted();
    const current = await walletReply(provider.read(), signal);
    signal?.throwIfAborted();
    if (
      current.account !== identity.account ||
      current.network !== identity.network
    )
      throw new Error("Wallet changed");
    return current;
  }
  assertNetwork(identity.network, expectedNetwork);
  const { xdr } = await send("challenge", await live());
  if (!xdr) throw new Error("Missing challenge");
  await live();
  validateSignIn(xdr, identity, signer, domain, expectedNetwork);
  const signedXdr = await walletReply(provider.sign(xdr), signal);
  const { accountId: id } = await send("verify", {
    ...(await live()),
    signedXdr,
  });
  if (typeof id !== "string" || !id) throw new Error("Missing account");
  async function check() {
    const session = await send("session", await live());
    if (session.accountId !== id) throw new Error("Session expired");
    await live();
  }
  await check();
  return { id, check };
}
