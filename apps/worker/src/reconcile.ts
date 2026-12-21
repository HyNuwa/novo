import type { DirectCheckoutStore } from "@novo/database/direct";
import type {
  ReconciliationStore,
  SettlementProjectionStatus,
  VerifiedCreditInput,
} from "@novo/database/reconciliation";
import { calculateSplit } from "@novo/domain";
import {
  Contract,
  Networks,
  StrKey,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

const MAINNET_USDC_SAC =
  "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const HEX64_RE = /^[0-9a-f]{64}$/;

export type ReconcilePin = {
  readonly network: string;
  readonly rpcUrl: string;
  readonly contractId: string;
  readonly wasmDigest: string;
  readonly usdcSac: string;
  readonly maxScanId: bigint;
};

export const TESTNET_RECONCILE_PIN = {
  network: Networks.TESTNET,
  contractId: "CBJ33LM3DCYJHM5ECKZWGTQTLNSPTSNOLE63W2JGFQUCCYI7L5PRK4BV",
  wasmDigest:
    "eb3e79d43e816ed9332e65e084d5d364f79e0930d26c860387700580d36abc96",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  maxScanId: 10_000n,
} as const;

function assertHttpsRpcUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Invalid STELLAR_RPC_URL");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("STELLAR_RPC_URL must use HTTPS");
  }
  return raw;
}

export function getActiveReconcilePin(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ReconcilePin {
  const rawMode = (
    env.NOVO_STELLAR_NETWORK ?? env.NEXT_PUBLIC_NOVO_STELLAR_NETWORK
  )
    ?.trim()
    .toLowerCase();
  const mainnet = rawMode === "mainnet" || rawMode === "public";
  if (rawMode && rawMode !== "testnet" && !mainnet) {
    throw new Error("Invalid Stellar network");
  }
  const rpcOverride = env.STELLAR_RPC_URL?.trim();
  const contractOverride = env.NOVO_DIRECT_CONTRACT_ID?.trim();
  const wasmOverride = env.NOVO_DIRECT_WASM_DIGEST?.trim();
  const usdcOverride = env.NOVO_USDC_SAC?.trim();

  if (!mainnet) {
    const contractId = contractOverride || TESTNET_RECONCILE_PIN.contractId;
    const wasmDigest = wasmOverride || TESTNET_RECONCILE_PIN.wasmDigest;
    const usdcSac = usdcOverride || TESTNET_RECONCILE_PIN.usdcSac;
    if (!StrKey.isValidContract(contractId)) {
      throw new Error("Invalid NOVO_DIRECT_CONTRACT_ID");
    }
    if (!HEX64_RE.test(wasmDigest)) {
      throw new Error("Invalid NOVO_DIRECT_WASM_DIGEST");
    }
    if (!StrKey.isValidContract(usdcSac)) {
      throw new Error("Invalid NOVO_USDC_SAC");
    }
    return {
      network: TESTNET_RECONCILE_PIN.network,
      rpcUrl: rpcOverride
        ? assertHttpsRpcUrl(rpcOverride)
        : "https://soroban-testnet.stellar.org",
      contractId,
      wasmDigest,
      usdcSac,
      maxScanId: TESTNET_RECONCILE_PIN.maxScanId,
    };
  }

  if (!rpcOverride) {
    throw new Error("Set STELLAR_RPC_URL for Stellar Mainnet");
  }
  if (!contractOverride || !StrKey.isValidContract(contractOverride)) {
    throw new Error("Set a valid NOVO_DIRECT_CONTRACT_ID for Stellar Mainnet");
  }
  const wasmDigest = wasmOverride || TESTNET_RECONCILE_PIN.wasmDigest;
  if (!HEX64_RE.test(wasmDigest)) {
    throw new Error("Invalid NOVO_DIRECT_WASM_DIGEST");
  }
  const usdcSac = usdcOverride || MAINNET_USDC_SAC;
  if (!StrKey.isValidContract(usdcSac)) {
    throw new Error("Invalid NOVO_USDC_SAC");
  }
  return {
    network: Networks.PUBLIC,
    rpcUrl: assertHttpsRpcUrl(rpcOverride),
    contractId: contractOverride,
    wasmDigest,
    usdcSac,
    maxScanId: TESTNET_RECONCILE_PIN.maxScanId,
  };
}

export type ReconcileRpc = Pick<
  rpc.Server,
  "getNetwork" | "getHealth" | "getLedgerEntries" | "getTransaction"
>;

export type ReconcileSummary = {
  ledger: number;
  scannedLinks: number;
  transitions: number;
  notificationsCreated: number;
  attemptsResolved: number;
  retentionGap: boolean;
  gapReason?: string;
};

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

function instanceOf(value?: xdr.LedgerEntryData) {
  if (
    value?.type === "contractData" &&
    value.contractData.val.type === "scvContractInstance"
  ) {
    return value.contractData.val.instance;
  }
  return undefined;
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  throw new Error(`Invalid ${field}`);
}

function linkKey(contract: Contract, id: bigint): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: contract.address().toScAddress(),
      key: nativeToScVal(id, { type: "u64" }),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}

type DecodedLink = {
  status: SettlementProjectionStatus;
  creator: string;
  asset: string;
  basePrice: string;
  expiresAt: bigint;
  payer?: string;
  paidPrice?: string;
  paidAt?: bigint;
  credits: VerifiedCreditInput[];
};

function decodeLink(raw: unknown, ledgerTime: bigint): DecodedLink {
  if (!raw || typeof raw !== "object") {
    throw new Error("Unreadable link entry");
  }
  const record = raw as { terms?: Record<string, unknown>; state?: unknown };
  const terms = record.terms;
  if (!terms || typeof terms !== "object") {
    throw new Error("Missing link terms");
  }
  const asset = String(terms.asset);
  const creator = String(terms.creator);
  const base = toBigInt(terms.base, "base");
  const expiresAt = toBigInt(terms.expires, "expires");
  const rawRecipients = terms.recipients;
  if (!Array.isArray(rawRecipients)) {
    throw new Error("Missing recipients");
  }
  const recipients = rawRecipients.map((entry) => {
    if (!Array.isArray(entry) || entry.length !== 2) {
      throw new Error("Invalid recipient tuple");
    }
    return {
      address: String(entry[0]),
      bps: Number(entry[1]),
    };
  });

  const rawState = record.state;
  if (!Array.isArray(rawState) || typeof rawState[0] !== "string") {
    throw new Error("Unsupported link state");
  }

  if (
    rawState[0] === "Paid" &&
    rawState[1] &&
    typeof rawState[1] === "object"
  ) {
    const receipt = rawState[1] as Record<string, unknown>;
    if (!Array.isArray(receipt.credits)) {
      throw new Error("Invalid receipt credits");
    }
    const credits: VerifiedCreditInput[] = receipt.credits.map(
      (amount, position) => {
        const recipient = recipients[position];
        if (!recipient) {
          throw new Error("Receipt credit mismatch");
        }
        return {
          position,
          recipient: recipient.address,
          bps: recipient.bps,
          amount: toBigInt(amount, "credit").toString(),
        };
      },
    );
    return {
      status: "paid",
      creator,
      asset,
      basePrice: base.toString(),
      expiresAt,
      payer: String(receipt.payer),
      paidPrice: toBigInt(receipt.price, "price").toString(),
      paidAt: toBigInt(receipt.at, "paidAt"),
      credits,
    };
  }

  const split = calculateSplit(
    base,
    recipients.map((r) => ({ address: r.address, bps: BigInt(r.bps) })),
  );
  const credits: VerifiedCreditInput[] = split.map((credit, position) => ({
    position,
    recipient: credit.address,
    bps: recipients[position]?.bps ?? 0,
    amount: credit.amount.toString(),
  }));

  if (rawState[0] === "Cancelled") {
    return {
      status: "cancelled",
      creator,
      asset,
      basePrice: base.toString(),
      expiresAt,
      credits,
    };
  }
  if (rawState[0] === "Open") {
    return {
      status: ledgerTime >= expiresAt ? "expired" : "open",
      creator,
      asset,
      basePrice: base.toString(),
      expiresAt,
      credits,
    };
  }
  throw new Error("Unsupported link state");
}

export async function reconcileDirectSettlement(
  server: ReconcileRpc,
  stores: {
    reconciliation: ReconciliationStore;
    direct: DirectCheckoutStore;
  },
  pin: Pick<
    ReconcilePin,
    "network" | "contractId" | "wasmDigest" | "usdcSac" | "maxScanId"
  > = getActiveReconcilePin(),
): Promise<ReconcileSummary> {
  const { network, contractId, wasmDigest, usdcSac, maxScanId } = pin;

  if ((await server.getNetwork()).passphrase !== network) {
    throw new Error("Wrong network");
  }

  const health = await server.getHealth();
  if (
    health.status !== "healthy" ||
    !Number.isSafeInteger(health.latestLedger) ||
    health.latestLedger <= 0
  ) {
    throw new Error("Stellar RPC unhealthy");
  }
  const rawCloseTime = (
    health as { latestLedgerCloseTime?: string | number | bigint }
  ).latestLedgerCloseTime;
  if (rawCloseTime === undefined) {
    throw new Error("Missing ledger timestamp");
  }
  const ledgerTime = BigInt(rawCloseTime);
  if (ledgerTime <= 0n) {
    throw new Error("Invalid ledger timestamp");
  }

  const contract = new Contract(contractId);
  const instanceKey = contract.getFootprint();
  const usdcKey = new Contract(usdcSac).getFootprint();
  const instanceKeyXdr = instanceKey.toXDR("base64");
  const usdcKeyXdr = usdcKey.toXDR("base64");

  const core = await server.getLedgerEntries(instanceKey, usdcKey);
  const coreMap = new Map(core.entries.map((e) => [e.key.toXDR("base64"), e]));
  const usdcInstance = instanceOf(coreMap.get(usdcKeyXdr)?.val);
  const contractInstance = instanceOf(coreMap.get(instanceKeyXdr)?.val);
  const exe = contractInstance?.executable;
  const config = new Map(
    (contractInstance?.storage ?? []).map((p) => [
      String(scValToNative(p.key)),
      scValToNative(p.val),
    ]),
  );

  if (
    usdcInstance?.executable.type !== "contractExecutableStellarAsset" ||
    exe?.type !== "contractExecutableWasm" ||
    bytesToHex(exe.wasmHash.value) !== wasmDigest ||
    config.get("Asset") !== usdcSac
  ) {
    throw new Error("Deployment pin mismatch");
  }

  const lastId = toBigInt(config.get("LastId"), "LastId");
  if (lastId < 0n) {
    throw new Error("Invalid link counter");
  }

  const cursor = await stores.reconciliation.getCursor(network, contractId);
  const gapReasons: string[] = [];

  if (
    cursor &&
    cursor.lastVerifiedLedger > 0n &&
    BigInt(health.oldestLedger) > cursor.lastVerifiedLedger
  ) {
    gapReasons.push(
      `Saved cursor ledger ${cursor.lastVerifiedLedger.toString()} predates RPC oldest ledger ${health.oldestLedger}`,
    );
  }
  if (cursor && lastId < cursor.lastScannedId) {
    gapReasons.push("On-chain link counter regressed below saved cursor");
  }

  let targetLastId = lastId;
  if (cursor && cursor.lastScannedId > targetLastId) {
    targetLastId = cursor.lastScannedId;
  }
  if (targetLastId > maxScanId) {
    gapReasons.push("On-chain link counter exceeds pilot scan budget");
    targetLastId = maxScanId;
  }

  let attemptsResolved = 0;
  const pendingAttempts = await stores.direct.listPendingAttempts(
    network,
    contractId,
  );
  for (const attempt of pendingAttempts) {
    const tx = await server.getTransaction(attempt.txHash);
    if (tx.status === "SUCCESS") {
      await stores.direct.resolveAttempt(
        network,
        attempt.txHash,
        "confirmed",
        BigInt(tx.ledger),
      );
      attemptsResolved += 1;
    } else if (tx.status === "FAILED") {
      await stores.direct.resolveAttempt(network, attempt.txHash, "failed");
      attemptsResolved += 1;
    }
  }

  let scannedLinks = 0;
  let transitions = 0;
  let notificationsCreated = 0;

  for (let start = 1n; start <= targetLastId; start += 200n) {
    const keys: { id: bigint; key: xdr.LedgerKey; xdrKey: string }[] = [];
    for (let id = start; id < start + 200n && id <= targetLastId; id += 1n) {
      const key = linkKey(contract, id);
      keys.push({ id, key, xdrKey: key.toXDR("base64") });
    }
    const batch = await server.getLedgerEntries(...keys.map((k) => k.key));
    const byKey = new Map(batch.entries.map((e) => [e.key.toXDR("base64"), e]));

    for (const item of keys) {
      const entry = byKey.get(item.xdrKey);
      if (!entry || entry.val.type !== "contractData") {
        gapReasons.push(`Missing on-chain link #${item.id.toString()}`);
        continue;
      }
      const decoded = decodeLink(
        scValToNative(entry.val.contractData.val),
        ledgerTime,
      );
      const txHash =
        decoded.status === "paid"
          ? await stores.direct.getConfirmedAttemptTxHash(
              network,
              contractId,
              item.id,
            )
          : undefined;
      const result = await stores.reconciliation.applyVerifiedSettlement({
        network,
        contractId,
        onChainId: item.id,
        status: decoded.status,
        creator: decoded.creator,
        asset: decoded.asset,
        basePrice: decoded.basePrice,
        expiresAt: decoded.expiresAt,
        verifiedLedger: BigInt(health.latestLedger),
        credits: decoded.credits,
        ...(decoded.payer !== undefined ? { payer: decoded.payer } : {}),
        ...(decoded.paidPrice !== undefined
          ? { paidPrice: decoded.paidPrice }
          : {}),
        ...(decoded.paidAt !== undefined ? { paidAt: decoded.paidAt } : {}),
        ...(txHash !== undefined ? { txHash } : {}),
      });
      scannedLinks += 1;
      if (result.transitioned) transitions += 1;
      notificationsCreated += result.notificationsCreated;
    }
  }

  const retentionGap = gapReasons.length > 0;
  const gapReason = retentionGap ? gapReasons.join("; ") : undefined;
  await stores.reconciliation.updateCursor({
    network,
    contractId,
    lastVerifiedLedger: BigInt(health.latestLedger),
    lastScannedId: targetLastId,
    retentionGap,
    ...(gapReason !== undefined ? { gapReason } : {}),
  });

  return {
    ledger: health.latestLedger,
    scannedLinks,
    transitions,
    notificationsCreated,
    attemptsResolved,
    retentionGap,
    ...(gapReason !== undefined ? { gapReason } : {}),
  };
}
