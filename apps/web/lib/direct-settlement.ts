import {
  LocalPaymentLink,
  calculatePrice,
  calculateSplit,
  type PriceSchedule,
  type Recipient,
} from "@novo/domain";
import {
  Address,
  Contract,
  Networks,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { MAINNET_USDC_SAC, parseNetworkMode } from "./network-config";

const HEX64_RE = /^[0-9a-f]{64}$/;

export type DirectPin = {
  readonly network: string;
  readonly rpcUrl: string;
  readonly contractId: string;
  readonly wasmDigest: string;
  readonly usdcSac: string;
  readonly assetSymbol: "USDC";
  readonly assetDecimals: 7;
  readonly interfaceVersion: 1;
  readonly novoFeeStroops: 0n;
};

export const TESTNET_DIRECT_PIN: DirectPin = {
  network: Networks.TESTNET,
  rpcUrl: "https://soroban-testnet.stellar.org",
  contractId: "CBJ33LM3DCYJHM5ECKZWGTQTLNSPTSNOLE63W2JGFQUCCYI7L5PRK4BV",
  wasmDigest:
    "eb3e79d43e816ed9332e65e084d5d364f79e0930d26c860387700580d36abc96",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  assetSymbol: "USDC",
  assetDecimals: 7,
  interfaceVersion: 1,
  novoFeeStroops: 0n,
} as const;

function assertHttpsRpcUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new SettlementError("INVALID_TERMS", "Invalid STELLAR_RPC_URL");
  }
  if (parsed.protocol !== "https:") {
    throw new SettlementError(
      "INVALID_TERMS",
      "STELLAR_RPC_URL must use HTTPS",
    );
  }
  return raw;
}

export function getActiveDirectPin(
  env: Readonly<Record<string, string | undefined>> = process.env,
): DirectPin {
  const mode = parseNetworkMode(
    env.NOVO_STELLAR_NETWORK ?? env.NEXT_PUBLIC_NOVO_STELLAR_NETWORK,
  );
  const rpcOverride = env.STELLAR_RPC_URL?.trim();
  const contractOverride = env.NOVO_DIRECT_CONTRACT_ID?.trim();
  const wasmOverride = env.NOVO_DIRECT_WASM_DIGEST?.trim();
  const usdcOverride = env.NOVO_USDC_SAC?.trim();

  if (mode === "testnet") {
    const contractId = contractOverride || TESTNET_DIRECT_PIN.contractId;
    const wasmDigest = wasmOverride || TESTNET_DIRECT_PIN.wasmDigest;
    const usdcSac = usdcOverride || TESTNET_DIRECT_PIN.usdcSac;
    if (!StrKey.isValidContract(contractId)) {
      throw new SettlementError(
        "INVALID_TERMS",
        "Invalid NOVO_DIRECT_CONTRACT_ID",
      );
    }
    if (!HEX64_RE.test(wasmDigest)) {
      throw new SettlementError(
        "INVALID_TERMS",
        "Invalid NOVO_DIRECT_WASM_DIGEST",
      );
    }
    if (!StrKey.isValidContract(usdcSac)) {
      throw new SettlementError("INVALID_TERMS", "Invalid NOVO_USDC_SAC");
    }
    return {
      ...TESTNET_DIRECT_PIN,
      rpcUrl: rpcOverride
        ? assertHttpsRpcUrl(rpcOverride)
        : TESTNET_DIRECT_PIN.rpcUrl,
      contractId,
      wasmDigest,
      usdcSac,
    };
  }

  if (!rpcOverride) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Set STELLAR_RPC_URL for Stellar Mainnet",
    );
  }
  if (!contractOverride || !StrKey.isValidContract(contractOverride)) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Set a valid NOVO_DIRECT_CONTRACT_ID for Stellar Mainnet",
    );
  }
  const wasmDigest = wasmOverride || TESTNET_DIRECT_PIN.wasmDigest;
  if (!HEX64_RE.test(wasmDigest)) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Invalid NOVO_DIRECT_WASM_DIGEST",
    );
  }
  const usdcSac = usdcOverride || MAINNET_USDC_SAC;
  if (!StrKey.isValidContract(usdcSac)) {
    throw new SettlementError("INVALID_TERMS", "Invalid NOVO_USDC_SAC");
  }
  return {
    network: Networks.PUBLIC,
    rpcUrl: assertHttpsRpcUrl(rpcOverride),
    contractId: contractOverride,
    wasmDigest,
    usdcSac,
    assetSymbol: "USDC",
    assetDecimals: 7,
    interfaceVersion: 1,
    novoFeeStroops: 0n,
  };
}

function networkLabel(pin: DirectPin): string {
  return pin.network === Networks.PUBLIC
    ? "Stellar Mainnet"
    : "Stellar Testnet";
}

const STROOPS_PER_USDC = 10_000_000n;
const USDC_PATTERN = /^\d+(?:\.\d{1,7})?$/;
const CONTRACT_ERROR_PATTERN = /Error\(Contract,\s*#([1-5])\)/;

export type SettlementErrorCode =
  | "DEPLOYMENT_MISMATCH"
  | "NOT_FOUND"
  | "CLOSED"
  | "EXPIRED"
  | "PRICE_CHANGED"
  | "SELF_PAYMENT"
  | "INVALID_TERMS"
  | "SIMULATION_FAILED"
  | "SUBMISSION_FAILED";

export class SettlementError extends Error {
  readonly code: SettlementErrorCode;
  readonly currentPrice?: bigint;

  constructor(
    code: SettlementErrorCode,
    message: string,
    currentPrice?: bigint,
  ) {
    super(message);
    this.name = "SettlementError";
    this.code = code;
    if (currentPrice !== undefined) {
      this.currentPrice = currentPrice;
    }
  }
}

export type SettlementRpc = Pick<
  rpc.Server,
  | "getNetwork"
  | "getLedgerEntries"
  | "getLatestLedger"
  | "getLedgers"
  | "getAccount"
  | "simulateTransaction"
  | "sendTransaction"
  | "pollTransaction"
>;

export type DirectLinkRecipient = {
  address: string;
  bps: number;
};

export type DirectLinkCredit = {
  address: string;
  amount: bigint;
};

export type DirectLinkReceipt = {
  payer: string;
  price: bigint;
  at: bigint;
  credits: DirectLinkCredit[];
};

export type DirectLinkState =
  | { status: "open" }
  | { status: "cancelled" }
  | { status: "paid"; receipt: DirectLinkReceipt };

export type DirectLinkView = {
  linkId: bigint;
  network: string;
  contractId: string;
  asset: string;
  assetSymbol: string;
  creator: string;
  base: bigint;
  early?: { amount: bigint; cutoff: bigint };
  expiresAt: bigint;
  recipients: DirectLinkRecipient[];
  state: DirectLinkState;
  window: "early" | "base" | "expired";
  ledger: number;
  ledgerTime: bigint;
  deploymentVerified: boolean;
  currentPrice?: bigint;
  currentCredits?: DirectLinkCredit[];
};

export type PreparedPay = {
  xdr: string;
  txHash: string;
  networkFeeStroops: bigint;
  authorizedPrice: bigint;
  credits: DirectLinkCredit[];
  novoFeeStroops: 0n;
};

export type PreparedPublish = {
  xdr: string;
  txHash: string;
  predictedLinkId: bigint;
  networkFeeStroops: bigint;
  novoFeeStroops: 0n;
};

export type PreparedCancel = {
  xdr: string;
  txHash: string;
  networkFeeStroops: bigint;
  novoFeeStroops: 0n;
};

export type PublishDirectLinkInput = {
  creator: string;
  base: bigint;
  early?: { amount: bigint; cutoff: bigint };
  expiresAt: bigint;
  recipients: { address: string; bps: number }[];
};

export type TransactionOutcome =
  | {
      status: "confirmed";
      txHash: string;
      ledger: number;
      returnValue?: unknown;
    }
  | { status: "pending"; txHash: string }
  | { status: "failed"; txHash: string; reason: string };

export function createTestnetRpc(): rpc.Server {
  return new rpc.Server(getActiveDirectPin().rpcUrl, { timeout: 15_000 });
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

function decodeXdrString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "bytes" in value) {
    const bytes = (value as { bytes?: unknown }).bytes;
    if (bytes instanceof Uint8Array) {
      return new TextDecoder().decode(bytes);
    }
  }
  throw new SettlementError("INVALID_TERMS", "Unexpected contract name format");
}

function assertValidPublicKey(address: string, label: string): void {
  if (!StrKey.isValidEd25519PublicKey(address)) {
    throw new SettlementError("INVALID_TERMS", `Invalid ${label} address`);
  }
}

export function formatUsdc(stroops: bigint): string {
  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const whole = abs / STROOPS_PER_USDC;
  const fracRaw = (abs % STROOPS_PER_USDC).toString().padStart(7, "0");
  const trimmed = fracRaw.replace(/0+$/, "").padEnd(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${trimmed}`;
}

export function parseUsdc(input: string): bigint {
  const trimmed = input.trim();
  if (!USDC_PATTERN.test(trimmed)) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Enter a positive USDC amount with up to 7 decimals",
    );
  }
  const [wholePart = "0", fracPart = ""] = trimmed.split(".");
  const stroops =
    BigInt(wholePart) * STROOPS_PER_USDC + BigInt(fracPart.padEnd(7, "0"));
  if (stroops <= 0n) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Enter an amount greater than zero",
    );
  }
  return stroops;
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

function readInstancePin(
  entries: rpc.Api.LedgerEntryResult[],
  contractKeyXdr: string,
  usdcKeyXdr: string,
  pin: DirectPin,
): { verified: boolean; reason?: string } {
  const byKey = new Map(
    entries.map((entry) => [entry.key.toXDR("base64"), entry]),
  );
  const contractEntry = byKey.get(contractKeyXdr);
  const usdcEntry = byKey.get(usdcKeyXdr);
  const usdcInstance = instanceOf(usdcEntry?.val);
  if (usdcInstance?.executable.type !== "contractExecutableStellarAsset") {
    return { verified: false, reason: "USDC asset contract pin mismatch" };
  }
  const contractInstance = instanceOf(contractEntry?.val);
  const exe = contractInstance?.executable;
  if (
    exe?.type !== "contractExecutableWasm" ||
    bytesToHex(exe.wasmHash.value) !== pin.wasmDigest
  ) {
    return { verified: false, reason: "Settlement contract code mismatch" };
  }
  const storage = new Map(
    (contractInstance?.storage ?? []).map((pair) => [
      String(scValToNative(pair.key)),
      scValToNative(pair.val),
    ]),
  );
  if (storage.get("Asset") !== pin.usdcSac) {
    return { verified: false, reason: "Settlement asset pin mismatch" };
  }
  return { verified: true };
}

function coreKeys(pin: DirectPin) {
  const contractKey = new Contract(pin.contractId).getFootprint();
  const usdcKey = new Contract(pin.usdcSac).getFootprint();
  return {
    contractKey,
    usdcKey,
    contractKeyXdr: contractKey.toXDR("base64"),
    usdcKeyXdr: usdcKey.toXDR("base64"),
  };
}

function linkKey(linkId: bigint, pin: DirectPin): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Contract(pin.contractId).address().toScAddress(),
      key: nativeToScVal(linkId, { type: "u64" }),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}

async function readLedgerTime(
  server: SettlementRpc,
  sequence: number,
): Promise<bigint> {
  const response = await server.getLedgers({
    startLedger: sequence,
    pagination: { limit: 1 },
  });
  const closeTime = response.ledgers[0]?.ledgerCloseTime;
  if (closeTime === undefined) {
    throw new SettlementError(
      "SIMULATION_FAILED",
      "Could not read latest Testnet ledger timestamp",
    );
  }
  return BigInt(closeTime);
}

function mapContractError(errorText: string): SettlementError {
  const match = CONTRACT_ERROR_PATTERN.exec(errorText);
  switch (match?.[1]) {
    case "1":
      return new SettlementError("INVALID_TERMS", "Payment terms are invalid");
    case "2":
      return new SettlementError("NOT_FOUND", "Payment link was not found");
    case "3":
      return new SettlementError(
        "CLOSED",
        "This payment link is already closed",
      );
    case "4":
      return new SettlementError("EXPIRED", "This payment link has expired");
    case "5":
      return new SettlementError(
        "PRICE_CHANGED",
        "The payable price changed. Review the updated amount before signing.",
      );
    default:
      return new SettlementError(
        "SIMULATION_FAILED",
        `Transaction simulation failed: ${errorText}`,
      );
  }
}

export async function verifyDeploymentPin(
  server: SettlementRpc,
): Promise<{ ledger: number; ledgerTime: bigint }> {
  const pin = getActiveDirectPin();
  const network = await server.getNetwork();
  if (network.passphrase !== pin.network) {
    throw new SettlementError(
      "DEPLOYMENT_MISMATCH",
      `Connected RPC is not ${networkLabel(pin)}`,
    );
  }
  const { contractKey, usdcKey, contractKeyXdr, usdcKeyXdr } = coreKeys(pin);
  const res = await server.getLedgerEntries(contractKey, usdcKey);
  const check = readInstancePin(res.entries, contractKeyXdr, usdcKeyXdr, pin);
  if (!check.verified) {
    throw new SettlementError(
      "DEPLOYMENT_MISMATCH",
      check.reason ?? "Deployment pin mismatch",
    );
  }
  const ledgerTime = await readLedgerTime(server, res.latestLedger);
  return { ledger: res.latestLedger, ledgerTime };
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  throw new SettlementError("INVALID_TERMS", `Invalid ${field} value`);
}

function decodeLinkEntry(
  raw: unknown,
  linkId: bigint,
  ledger: number,
  ledgerTime: bigint,
  deploymentVerified: boolean,
): DirectLinkView {
  if (!raw || typeof raw !== "object") {
    throw new SettlementError("NOT_FOUND", "Payment link entry is unreadable");
  }
  const record = raw as { terms?: Record<string, unknown>; state?: unknown };
  const terms = record.terms;
  if (!terms || typeof terms !== "object") {
    throw new SettlementError("INVALID_TERMS", "Missing link terms");
  }
  const asset = String(terms.asset);
  const creator = String(terms.creator);
  const base = toBigInt(terms.base, "base");
  const expiresAt = toBigInt(terms.expires, "expires");

  let early: { amount: bigint; cutoff: bigint } | undefined;
  const rawEarly = terms.early;
  if (Array.isArray(rawEarly)) {
    if (rawEarly[0] === "Early") {
      early = {
        amount: toBigInt(rawEarly[1], "early amount"),
        cutoff: toBigInt(rawEarly[2], "early cutoff"),
      };
    } else if (rawEarly[0] !== "None") {
      throw new SettlementError(
        "INVALID_TERMS",
        "Unsupported discount variant",
      );
    }
  }

  const rawRecipients = terms.recipients;
  if (!Array.isArray(rawRecipients)) {
    throw new SettlementError("INVALID_TERMS", "Missing recipients");
  }
  const recipients: DirectLinkRecipient[] = rawRecipients.map((entry) => {
    if (!Array.isArray(entry) || entry.length !== 2) {
      throw new SettlementError("INVALID_TERMS", "Invalid recipient tuple");
    }
    return {
      address: String(entry[0]),
      bps: Number(entry[1]),
    };
  });

  const rawState = record.state;
  if (!Array.isArray(rawState) || typeof rawState[0] !== "string") {
    throw new SettlementError("INVALID_TERMS", "Unsupported link state");
  }

  let state: DirectLinkState;
  if (rawState[0] === "Open") {
    state = { status: "open" };
  } else if (rawState[0] === "Cancelled") {
    state = { status: "cancelled" };
  } else if (
    rawState[0] === "Paid" &&
    rawState[1] &&
    typeof rawState[1] === "object"
  ) {
    const r = rawState[1] as Record<string, unknown>;
    if (!Array.isArray(r.credits)) {
      throw new SettlementError("INVALID_TERMS", "Invalid receipt credits");
    }
    const credits: DirectLinkCredit[] = r.credits.map((amount, idx) => {
      const recipient = recipients[idx];
      if (!recipient) {
        throw new SettlementError("INVALID_TERMS", "Receipt credit mismatch");
      }
      return {
        address: recipient.address,
        amount: toBigInt(amount, "credit"),
      };
    });
    state = {
      status: "paid",
      receipt: {
        payer: String(r.payer),
        price: toBigInt(r.price, "receipt price"),
        at: toBigInt(r.at, "receipt timestamp"),
        credits,
      },
    };
  } else {
    throw new SettlementError("INVALID_TERMS", "Unsupported link state");
  }

  const schedule: PriceSchedule = early
    ? { base, early, expiresAt }
    : { base, expiresAt };
  let window: "early" | "base" | "expired" = "expired";
  let currentPrice: bigint | undefined;
  let currentCredits: DirectLinkCredit[] | undefined;

  if (ledgerTime < expiresAt) {
    window = early && ledgerTime < early.cutoff ? "early" : "base";
    if (state.status === "open") {
      currentPrice = calculatePrice(schedule, ledgerTime);
      const domainRecipients: Recipient[] = recipients.map((r) => ({
        address: r.address,
        bps: BigInt(r.bps),
      }));
      currentCredits = calculateSplit(currentPrice, domainRecipients);
    }
  }

  const pin = getActiveDirectPin();
  const view: DirectLinkView = {
    linkId,
    network: pin.network,
    contractId: pin.contractId,
    asset,
    assetSymbol: pin.assetSymbol,
    creator,
    base,
    expiresAt,
    recipients,
    state,
    window,
    ledger,
    ledgerTime,
    deploymentVerified,
  };
  if (early !== undefined) view.early = early;
  if (currentPrice !== undefined) view.currentPrice = currentPrice;
  if (currentCredits !== undefined) view.currentCredits = currentCredits;
  return view;
}

export async function readDirectLink(
  server: SettlementRpc,
  linkId: bigint,
): Promise<DirectLinkView> {
  if (linkId <= 0n) {
    throw new SettlementError("INVALID_TERMS", "Invalid link ID");
  }
  const pin = getActiveDirectPin();
  const network = await server.getNetwork();
  if (network.passphrase !== pin.network) {
    throw new SettlementError(
      "DEPLOYMENT_MISMATCH",
      `Connected RPC is not ${networkLabel(pin)}`,
    );
  }
  const { contractKey, usdcKey, contractKeyXdr, usdcKeyXdr } = coreKeys(pin);
  const entryKey = linkKey(linkId, pin);
  const entryKeyXdr = entryKey.toXDR("base64");
  const res = await server.getLedgerEntries(contractKey, usdcKey, entryKey);
  const check = readInstancePin(res.entries, contractKeyXdr, usdcKeyXdr, pin);
  const linkEntry = res.entries.find(
    (entry) => entry.key.toXDR("base64") === entryKeyXdr,
  );
  if (!linkEntry || linkEntry.val.type !== "contractData") {
    throw new SettlementError("NOT_FOUND", "Payment link was not found");
  }
  const ledgerTime = await readLedgerTime(server, res.latestLedger);
  const decoded = scValToNative(linkEntry.val.contractData.val);
  return decodeLinkEntry(
    decoded,
    linkId,
    res.latestLedger,
    ledgerTime,
    check.verified,
  );
}

export async function preparePay(
  server: SettlementRpc,
  input: { linkId: bigint; payer: string; authorizedPrice: bigint },
): Promise<PreparedPay> {
  assertValidPublicKey(input.payer, "payer");
  if (input.authorizedPrice <= 0n) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Authorized price must be positive",
    );
  }
  await verifyDeploymentPin(server);
  const link = await readDirectLink(server, input.linkId);
  if (!link.deploymentVerified) {
    throw new SettlementError(
      "DEPLOYMENT_MISMATCH",
      "Deployment verification failed; signing is blocked",
    );
  }
  if (link.state.status !== "open") {
    throw new SettlementError("CLOSED", "This payment link is already closed");
  }
  if (link.window === "expired" || link.currentPrice === undefined) {
    throw new SettlementError("EXPIRED", "This payment link has expired");
  }
  if (link.recipients.some((r) => r.address === input.payer)) {
    throw new SettlementError(
      "SELF_PAYMENT",
      "A recipient address cannot pay this link",
    );
  }
  if (link.currentPrice !== input.authorizedPrice) {
    throw new SettlementError(
      "PRICE_CHANGED",
      "The payable price changed. Review the updated amount before signing.",
      link.currentPrice,
    );
  }
  const credits =
    link.currentCredits ??
    calculateSplit(
      link.currentPrice,
      link.recipients.map((r) => ({ address: r.address, bps: BigInt(r.bps) })),
    );

  const pin = getActiveDirectPin();
  const account = await server.getAccount(input.payer);
  const contract = new Contract(pin.contractId);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: pin.network,
  })
    .addOperation(
      contract.call(
        "pay",
        nativeToScVal(input.linkId, { type: "u64" }),
        new Address(input.payer).toScVal(),
        nativeToScVal(input.authorizedPrice, { type: "i128" }),
      ),
    )
    .setTimeout(300)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw mapContractError(sim.error);
  }
  const assembled = rpc.assembleTransaction(tx, sim).build();
  return {
    xdr: assembled.toXDR(),
    txHash: bytesToHex(assembled.hash()),
    networkFeeStroops: BigInt(assembled.fee),
    authorizedPrice: input.authorizedPrice,
    credits,
    novoFeeStroops: pin.novoFeeStroops,
  };
}

export async function preparePublish(
  server: SettlementRpc,
  input: PublishDirectLinkInput,
): Promise<PreparedPublish> {
  assertValidPublicKey(input.creator, "creator");
  for (const recipient of input.recipients) {
    assertValidPublicKey(recipient.address, "recipient");
  }
  const schedule: PriceSchedule = input.early
    ? { base: input.base, early: input.early, expiresAt: input.expiresAt }
    : { base: input.base, expiresAt: input.expiresAt };
  try {
    new LocalPaymentLink(
      schedule,
      input.recipients.map((r) => ({
        address: r.address,
        bps: BigInt(r.bps),
      })),
    );
  } catch (error) {
    throw new SettlementError(
      "INVALID_TERMS",
      error instanceof Error ? error.message : "Invalid payment terms",
    );
  }

  const { ledgerTime } = await verifyDeploymentPin(server);
  if (input.expiresAt <= ledgerTime) {
    throw new SettlementError("INVALID_TERMS", "Expiry must be in the future");
  }
  if (input.early && input.early.cutoff <= ledgerTime) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Early-bird cutoff must be in the future",
    );
  }

  const earlyScVal = xdr.ScVal.scvVec(
    input.early
      ? [
          nativeToScVal("Early", { type: "symbol" }),
          nativeToScVal(input.early.amount, { type: "i128" }),
          nativeToScVal(input.early.cutoff, { type: "u64" }),
        ]
      : [nativeToScVal("None", { type: "symbol" })],
  );

  const recipientsScVal = xdr.ScVal.scvVec(
    input.recipients.map((r) =>
      xdr.ScVal.scvVec([
        new Address(r.address).toScVal(),
        nativeToScVal(r.bps, { type: "u32" }),
      ]),
    ),
  );

  const pin = getActiveDirectPin();
  // Soroban struct maps require keys in lexicographical order.
  const termsScVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("asset", { type: "symbol" }),
      val: new Address(pin.usdcSac).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("base", { type: "symbol" }),
      val: nativeToScVal(input.base, { type: "i128" }),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("creator", { type: "symbol" }),
      val: new Address(input.creator).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("early", { type: "symbol" }),
      val: earlyScVal,
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("expires", { type: "symbol" }),
      val: nativeToScVal(input.expiresAt, { type: "u64" }),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("recipients", { type: "symbol" }),
      val: recipientsScVal,
    }),
  ]);

  const account = await server.getAccount(input.creator);
  const contract = new Contract(pin.contractId);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: pin.network,
  })
    .addOperation(contract.call("publish", termsScVal))
    .setTimeout(300)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw mapContractError(sim.error);
  }
  const predictedLinkId = toBigInt(
    sim.result ? scValToNative(sim.result.retval) : undefined,
    "predictedLinkId",
  );
  const assembled = rpc.assembleTransaction(tx, sim).build();
  return {
    xdr: assembled.toXDR(),
    txHash: bytesToHex(assembled.hash()),
    predictedLinkId,
    networkFeeStroops: BigInt(assembled.fee),
    novoFeeStroops: pin.novoFeeStroops,
  };
}

export async function prepareCancel(
  server: SettlementRpc,
  input: { linkId: bigint; creator: string },
): Promise<PreparedCancel> {
  assertValidPublicKey(input.creator, "creator");
  await verifyDeploymentPin(server);
  const link = await readDirectLink(server, input.linkId);
  if (link.state.status !== "open") {
    throw new SettlementError("CLOSED", "This payment link is already closed");
  }
  if (link.window === "expired") {
    throw new SettlementError("EXPIRED", "This payment link has expired");
  }
  if (link.creator !== input.creator) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Only the link creator can cancel this link",
    );
  }

  const pin = getActiveDirectPin();
  const account = await server.getAccount(input.creator);
  const contract = new Contract(pin.contractId);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: pin.network,
  })
    .addOperation(
      contract.call("cancel", nativeToScVal(input.linkId, { type: "u64" })),
    )
    .setTimeout(300)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw mapContractError(sim.error);
  }
  const assembled = rpc.assembleTransaction(tx, sim).build();
  return {
    xdr: assembled.toXDR(),
    txHash: bytesToHex(assembled.hash()),
    networkFeeStroops: BigInt(assembled.fee),
    novoFeeStroops: pin.novoFeeStroops,
  };
}

export function verifySignedPayEnvelope(
  signedXdr: string,
  expected: { linkId: bigint; payer: string; authorizedPrice: bigint },
): string {
  const pin = getActiveDirectPin();
  let tx: unknown;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, pin.network);
  } catch {
    throw new SettlementError("INVALID_TERMS", "Invalid transaction envelope");
  }
  if (!(tx instanceof Transaction)) {
    throw new SettlementError("INVALID_TERMS", "Expected a direct transaction");
  }
  if (tx.source !== expected.payer) {
    throw new SettlementError("INVALID_TERMS", "Transaction source mismatch");
  }
  if (tx.operations.length !== 1) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Expected a single settlement operation",
    );
  }
  const op = tx.operations[0];
  if (
    !op ||
    op.type !== "invokeHostFunction" ||
    op.func.type !== "hostFunctionTypeInvokeContract"
  ) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Expected a contract invocation",
    );
  }
  const invoke = op.func.invokeContract;
  const targetContract = Address.fromScAddress(
    invoke.contractAddress,
  ).toString();
  if (targetContract !== pin.contractId) {
    throw new SettlementError("INVALID_TERMS", "Unexpected contract address");
  }
  if (decodeXdrString(invoke.functionName) !== "pay") {
    throw new SettlementError("INVALID_TERMS", "Unexpected contract function");
  }
  if (invoke.args.length !== 3) {
    throw new SettlementError("INVALID_TERMS", "Unexpected argument count");
  }
  const [rawId, rawPayer, rawPrice] = invoke.args;
  if (
    !rawId ||
    !rawPayer ||
    !rawPrice ||
    scValToNative(rawId) !== expected.linkId ||
    scValToNative(rawPayer) !== expected.payer ||
    scValToNative(rawPrice) !== expected.authorizedPrice
  ) {
    throw new SettlementError("INVALID_TERMS", "Signed payment terms mismatch");
  }
  return bytesToHex(tx.hash());
}

export function verifySignedPublishEnvelope(
  signedXdr: string,
  expectedCreator: string,
): string {
  const pin = getActiveDirectPin();
  let tx: unknown;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, pin.network);
  } catch {
    throw new SettlementError("INVALID_TERMS", "Invalid transaction envelope");
  }
  if (!(tx instanceof Transaction)) {
    throw new SettlementError("INVALID_TERMS", "Expected a direct transaction");
  }
  if (tx.source !== expectedCreator) {
    throw new SettlementError("INVALID_TERMS", "Transaction source mismatch");
  }
  if (tx.operations.length !== 1) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Expected a single publication operation",
    );
  }
  const op = tx.operations[0];
  if (
    !op ||
    op.type !== "invokeHostFunction" ||
    op.func.type !== "hostFunctionTypeInvokeContract"
  ) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Expected a contract invocation",
    );
  }
  const invoke = op.func.invokeContract;
  const targetContract = Address.fromScAddress(
    invoke.contractAddress,
  ).toString();
  if (targetContract !== pin.contractId) {
    throw new SettlementError("INVALID_TERMS", "Unexpected contract address");
  }
  if (decodeXdrString(invoke.functionName) !== "publish") {
    throw new SettlementError("INVALID_TERMS", "Unexpected contract function");
  }
  if (invoke.args.length !== 1) {
    throw new SettlementError("INVALID_TERMS", "Unexpected argument count");
  }
  return bytesToHex(tx.hash());
}

export function verifySignedCancelEnvelope(
  signedXdr: string,
  expected: { linkId: bigint; creator: string },
): string {
  const pin = getActiveDirectPin();
  let tx: unknown;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, pin.network);
  } catch {
    throw new SettlementError("INVALID_TERMS", "Invalid transaction envelope");
  }
  if (!(tx instanceof Transaction)) {
    throw new SettlementError("INVALID_TERMS", "Expected a direct transaction");
  }
  if (tx.source !== expected.creator) {
    throw new SettlementError("INVALID_TERMS", "Transaction source mismatch");
  }
  if (tx.operations.length !== 1) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Expected a single cancellation operation",
    );
  }
  const op = tx.operations[0];
  if (
    !op ||
    op.type !== "invokeHostFunction" ||
    op.func.type !== "hostFunctionTypeInvokeContract"
  ) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Expected a contract invocation",
    );
  }
  const invoke = op.func.invokeContract;
  const targetContract = Address.fromScAddress(
    invoke.contractAddress,
  ).toString();
  if (targetContract !== pin.contractId) {
    throw new SettlementError("INVALID_TERMS", "Unexpected contract address");
  }
  if (decodeXdrString(invoke.functionName) !== "cancel") {
    throw new SettlementError("INVALID_TERMS", "Unexpected contract function");
  }
  if (invoke.args.length !== 1) {
    throw new SettlementError("INVALID_TERMS", "Unexpected argument count");
  }
  const [rawId] = invoke.args;
  if (!rawId || scValToNative(rawId) !== expected.linkId) {
    throw new SettlementError(
      "INVALID_TERMS",
      "Signed cancellation terms mismatch",
    );
  }
  return bytesToHex(tx.hash());
}

export async function reconcileTransaction(
  server: SettlementRpc,
  txHash: string,
): Promise<TransactionOutcome> {
  const result = await server.pollTransaction(txHash);
  if (result.status === "SUCCESS") {
    return {
      status: "confirmed",
      txHash,
      ledger: result.ledger,
      ...(result.returnValue !== undefined
        ? { returnValue: scValToNative(result.returnValue) }
        : {}),
    };
  }
  if (result.status === "NOT_FOUND") {
    return { status: "pending", txHash };
  }
  return {
    status: "failed",
    txHash,
    reason: `Transaction failed with status ${result.status}`,
  };
}

export async function submitTransaction(
  server: SettlementRpc,
  signedXdr: string,
): Promise<TransactionOutcome> {
  const pin = getActiveDirectPin();
  const tx = TransactionBuilder.fromXDR(signedXdr, pin.network);
  if (!(tx instanceof Transaction)) {
    throw new SettlementError("INVALID_TERMS", "Expected a direct transaction");
  }
  let response = await server.sendTransaction(tx);
  for (let i = 0; response.status === "TRY_AGAIN_LATER" && i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    response = await server.sendTransaction(tx);
  }
  const txHash = bytesToHex(tx.hash());
  if (response.status === "ERROR") {
    return {
      status: "failed",
      txHash,
      reason: `Transaction rejected by ${networkLabel(pin)}`,
    };
  }
  if (response.status === "TRY_AGAIN_LATER") {
    return { status: "pending", txHash };
  }
  return reconcileTransaction(server, response.hash);
}
