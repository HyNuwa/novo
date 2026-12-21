export const STELLAR_TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
export const STELLAR_MAINNET_PASSPHRASE =
  "Public Global Stellar Network ; September 2015";
export const MAINNET_USDC_SAC =
  "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";

export type StellarNetworkMode = "testnet" | "mainnet";

export function parseNetworkMode(raw?: string): StellarNetworkMode {
  const mode = raw?.trim().toLowerCase();
  if (!mode || mode === "testnet") return "testnet";
  if (mode === "mainnet" || mode === "public") return "mainnet";
  throw new Error("Invalid Stellar network");
}

export function getPublicNetworkMode(): StellarNetworkMode {
  const raw =
    process.env.NEXT_PUBLIC_NOVO_STELLAR_NETWORK ||
    (typeof window === "undefined"
      ? process.env.NOVO_STELLAR_NETWORK
      : undefined);
  return parseNetworkMode(raw);
}

export function getExpectedNetworkPassphrase(
  mode: StellarNetworkMode = getPublicNetworkMode(),
): string {
  return mode === "mainnet"
    ? STELLAR_MAINNET_PASSPHRASE
    : STELLAR_TESTNET_PASSPHRASE;
}

export function getNetworkDisplayName(
  mode: StellarNetworkMode = getPublicNetworkMode(),
): string {
  return mode === "mainnet" ? "Stellar Mainnet" : "Stellar Testnet";
}

export function getExplorerTxUrl(
  txHash: string,
  mode: StellarNetworkMode = getPublicNetworkMode(),
): string {
  const slug = mode === "mainnet" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${slug}/tx/${txHash}`;
}

export function getExplorerContractUrl(
  contractId: string,
  mode: StellarNetworkMode = getPublicNetworkMode(),
): string {
  const slug = mode === "mainnet" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${slug}/contract/${contractId}`;
}
