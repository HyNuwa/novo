import {
  calculateProtectedRelease,
  calculateProtectedResolution,
  type ProtectedReleaseBreakdown,
  type ProtectedResolutionBreakdown,
  type Recipient,
} from "@novo/domain";
import type { EscrowAgreementView } from "@novo/database";
import {
  Address,
  Contract,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  hash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

const MAINNET_USDC_SAC =
  "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const HEX64_RE = /^[0-9a-f]{64}$/;

export type EscrowPins = {
  readonly network: string;
  readonly rpcUrl: string;
  readonly usdcSac: string;
  readonly trustlessWorkV2Wasm: string;
  readonly releaseRouteWasm: string;
  readonly resolutionRouteWasm: string;
  readonly feeBps: 30n;
  readonly novoFeeStroops: 0n;
};

export const TESTNET_ESCROW_PINS: EscrowPins = {
  network: Networks.TESTNET,
  rpcUrl: "https://soroban-testnet.stellar.org",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  trustlessWorkV2Wasm:
    "3d9241655390f03c80536a2ef29dc350fb6c50f4d29dec380c366ab7ec24263c",
  releaseRouteWasm:
    "0e402fe5f8ef83cfe45174f00a75cd0d0dac50acea2f5b82aadcadb42789fd79",
  resolutionRouteWasm:
    "0b03e8dbdeca60a892e961222f19e9094e66121202d89a36a942152466e28c99",
  feeBps: 30n,
  novoFeeStroops: 0n,
} as const;

function resolveEscrowNetworkMode(raw?: string): "testnet" | "mainnet" {
  const mode = raw?.trim().toLowerCase();
  if (!mode || mode === "testnet") return "testnet";
  if (mode === "mainnet" || mode === "public") return "mainnet";
  throw new ProtectedEscrowError("INVALID_TERMS", "Invalid Stellar network");
}

function assertEscrowHttpsUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ProtectedEscrowError("INVALID_TERMS", "Invalid STELLAR_RPC_URL");
  }
  if (parsed.protocol !== "https:") {
    throw new ProtectedEscrowError(
      "INVALID_TERMS",
      "STELLAR_RPC_URL must use HTTPS",
    );
  }
  return raw;
}

export function getActiveEscrowPins(
  env: Readonly<Record<string, string | undefined>> = process.env,
): EscrowPins {
  const mode = resolveEscrowNetworkMode(
    env.NOVO_STELLAR_NETWORK ?? env.NEXT_PUBLIC_NOVO_STELLAR_NETWORK,
  );
  const rpcOverride = env.STELLAR_RPC_URL?.trim();
  const usdcOverride = env.NOVO_USDC_SAC?.trim();
  const twWasm =
    env.NOVO_ESCROW_TW_WASM?.trim() || TESTNET_ESCROW_PINS.trustlessWorkV2Wasm;
  const releaseWasm =
    env.NOVO_ESCROW_RELEASE_WASM?.trim() ||
    TESTNET_ESCROW_PINS.releaseRouteWasm;
  const resolutionWasm =
    env.NOVO_ESCROW_RESOLUTION_WASM?.trim() ||
    TESTNET_ESCROW_PINS.resolutionRouteWasm;

  if (
    !HEX64_RE.test(twWasm) ||
    !HEX64_RE.test(releaseWasm) ||
    !HEX64_RE.test(resolutionWasm)
  ) {
    throw new ProtectedEscrowError(
      "INVALID_TERMS",
      "Invalid escrow WASM hash override",
    );
  }

  if (mode === "testnet") {
    const usdcSac = usdcOverride || TESTNET_ESCROW_PINS.usdcSac;
    if (!StrKey.isValidContract(usdcSac)) {
      throw new ProtectedEscrowError("INVALID_TERMS", "Invalid NOVO_USDC_SAC");
    }
    return {
      ...TESTNET_ESCROW_PINS,
      rpcUrl: rpcOverride
        ? assertEscrowHttpsUrl(rpcOverride)
        : TESTNET_ESCROW_PINS.rpcUrl,
      usdcSac,
      trustlessWorkV2Wasm: twWasm,
      releaseRouteWasm: releaseWasm,
      resolutionRouteWasm: resolutionWasm,
    };
  }

  if (!rpcOverride) {
    throw new ProtectedEscrowError(
      "INVALID_TERMS",
      "Set STELLAR_RPC_URL for Stellar Mainnet",
    );
  }
  const usdcSac = usdcOverride || MAINNET_USDC_SAC;
  if (!StrKey.isValidContract(usdcSac)) {
    throw new ProtectedEscrowError("INVALID_TERMS", "Invalid NOVO_USDC_SAC");
  }
  return {
    network: Networks.PUBLIC,
    rpcUrl: assertEscrowHttpsUrl(rpcOverride),
    usdcSac,
    trustlessWorkV2Wasm: twWasm,
    releaseRouteWasm: releaseWasm,
    resolutionRouteWasm: resolutionWasm,
    feeBps: 30n,
    novoFeeStroops: 0n,
  };
}

function escrowNetworkLabel(pins: EscrowPins): string {
  return pins.network === Networks.PUBLIC
    ? "Stellar Mainnet"
    : "Stellar Testnet";
}

export const LOCK_RISK_DISCLOSURE =
  "Trustless Work V2 freezes roles and route contracts after funding. If 2 or more signers on the 2-of-3 resolver multisig become unavailable, disputed funds cannot be unilaterally withdrawn on-chain.";

export type ProtectedEscrowErrorCode =
  | "FEATURE_DISABLED"
  | "PIN_MISMATCH"
  | "ROLE_MISMATCH"
  | "INVALID_TERMS"
  | "SIMULATION_FAILED"
  | "SUBMISSION_FAILED"
  | "ENVELOPE_MISMATCH";

export class ProtectedEscrowError extends Error {
  readonly code: ProtectedEscrowErrorCode;

  constructor(code: ProtectedEscrowErrorCode, message: string) {
    super(message);
    this.name = "ProtectedEscrowError";
    this.code = code;
  }
}

export type EscrowRpc = Pick<
  rpc.Server,
  | "getNetwork"
  | "getLedgerEntries"
  | "getAccount"
  | "simulateTransaction"
  | "sendTransaction"
  | "pollTransaction"
>;

export type EscrowPrepareActionInput =
  | {
      action: "fund";
      actor: string;
      amount: bigint;
    }
  | {
      action: "deliver";
      actor: string;
      milestoneIndex: number;
      evidenceRef: string;
    }
  | {
      action: "approve";
      actor: string;
      milestoneIndex: number;
    }
  | {
      action: "release";
      actor: string;
      milestoneIndex: number;
    }
  | {
      action: "dispute";
      actor: string;
      milestoneIndex: number;
      reason: string;
    }
  | {
      action: "resolve";
      actor: string;
      milestoneIndex: number;
      clientGross: bigint;
      teamGross: bigint;
    }
  | {
      action: "withdraw_excess";
      actor: string;
      amount: bigint;
    };

export type PreparedEscrowAction = {
  action: EscrowPrepareActionInput["action"];
  targetContract: string;
  targetFunction: string;
  xdr: string;
  txHash: string;
  networkFeeStroops: string;
  novoFeeStroops: "0";
  releaseBreakdown?: {
    gross: string;
    escrowFee: string;
    teamNet: string;
    credits: { address: string; amount: string }[];
  };
  resolutionBreakdown?: {
    milestoneGross: string;
    clientGross: string;
    clientFee: string;
    clientNet: string;
    teamGross: string;
    teamFee: string;
    teamNet: string;
    totalFee: string;
    teamCredits: { address: string; amount: string }[];
  };
  multisigRequired?: true;
  disclosure?: string;
};

export type ContractBindingCandidate = {
  escrowContractId: string;
  releaseRouteId: string;
  resolutionRouteId: string;
  adminAddress: string;
  feeAddress: string;
  asset: string;
  creatorAddress: string;
  clientAddress: string;
  resolverAddress: string;
  milestones: {
    amount: string;
    recipients: { address: string; bps: number }[];
  }[];
};

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function decodeXdrString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  if (
    value &&
    typeof value === "object" &&
    "bytes" in value &&
    (value as { bytes: unknown }).bytes instanceof Uint8Array
  ) {
    return new TextDecoder().decode((value as { bytes: Uint8Array }).bytes);
  }
  return String(value);
}

function assertValidAddress(address: string, label: string): void {
  if (
    !StrKey.isValidEd25519PublicKey(address) &&
    !StrKey.isValidContract(address)
  ) {
    throw new ProtectedEscrowError("INVALID_TERMS", `Invalid ${label} address`);
  }
}

function assertValidContractId(id: string, label: string): void {
  if (!StrKey.isValidContract(id)) {
    throw new ProtectedEscrowError("INVALID_TERMS", `Invalid ${label} ID`);
  }
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return BigInt(value);
  }
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    return BigInt(value);
  }
  throw new ProtectedEscrowError("PIN_MISMATCH", `Invalid on-chain ${field}`);
}

function readInstance(
  entries: rpc.Api.LedgerEntryResult[],
  contractId: string,
): xdr.ScContractInstance | undefined {
  const keyXdr = new Contract(contractId).getFootprint().toXDR("base64");
  const found = entries.find((e) => e.key.toXDR("base64") === keyXdr);
  if (
    !found ||
    found.val.type !== "contractData" ||
    found.val.contractData.val.type !== "scvContractInstance"
  ) {
    return undefined;
  }
  return found.val.contractData.val.instance;
}

function readWasmHash(instance: xdr.ScContractInstance): string | undefined {
  const exec = instance.executable;
  if (exec.type !== "contractExecutableWasm") return undefined;
  return bytesToHex(exec.wasmHash.value);
}

function findInstanceConfig(
  instance: xdr.ScContractInstance,
): Record<string, unknown> | undefined {
  const storage = instance.storage ?? [];
  for (const pair of storage) {
    const key = scValToNative(pair.key);
    const isConfig =
      key === "Config" || (Array.isArray(key) && key[0] === "Config");
    if (isConfig) {
      const val = scValToNative(pair.val);
      if (val && typeof val === "object" && !Array.isArray(val)) {
        return val as Record<string, unknown>;
      }
    }
  }
  return undefined;
}

function splitsMatch(
  onChainSplits: unknown,
  expected: { recipients: { address: string; bps: number }[] }[],
): boolean {
  if (
    !Array.isArray(onChainSplits) ||
    onChainSplits.length !== expected.length
  ) {
    return false;
  }
  for (let i = 0; i < expected.length; i += 1) {
    const raw = onChainSplits[i] as { recipients?: unknown } | undefined;
    const exp = expected[i]!;
    if (
      !raw ||
      !Array.isArray(raw.recipients) ||
      raw.recipients.length !== exp.recipients.length
    ) {
      return false;
    }
    for (let j = 0; j < exp.recipients.length; j += 1) {
      const tuple = raw.recipients[j];
      const er = exp.recipients[j]!;
      if (
        !Array.isArray(tuple) ||
        tuple.length !== 2 ||
        String(tuple[0]) !== er.address ||
        Number(tuple[1]) !== er.bps
      ) {
        return false;
      }
    }
  }
  return true;
}

function escrowDataKey(escrowContractId: string): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Contract(escrowContractId).address().toScAddress(),
      key: xdr.ScVal.scvVec([nativeToScVal("Escrow", { type: "symbol" })]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}

function serializeReleaseBreakdown(b: ProtectedReleaseBreakdown) {
  return {
    gross: b.gross.toString(),
    escrowFee: b.escrowFee.toString(),
    teamNet: b.teamNet.toString(),
    credits: b.credits.map((c) => ({
      address: c.address,
      amount: c.amount.toString(),
    })),
  };
}

function serializeResolutionBreakdown(b: ProtectedResolutionBreakdown) {
  return {
    milestoneGross: b.milestoneGross.toString(),
    clientGross: b.clientGross.toString(),
    clientFee: b.clientFee.toString(),
    clientNet: b.clientNet.toString(),
    teamGross: b.teamGross.toString(),
    teamFee: b.teamFee.toString(),
    teamNet: b.teamNet.toString(),
    totalFee: b.totalFee.toString(),
    teamCredits: b.teamCredits.map((c) => ({
      address: c.address,
      amount: c.amount.toString(),
    })),
  };
}

export function createTestnetEscrowRpc(): EscrowRpc {
  return new rpc.Server(getActiveEscrowPins().rpcUrl, { timeout: 15_000 });
}

export async function verifyAgreementContracts(
  server: Pick<EscrowRpc, "getNetwork" | "getLedgerEntries">,
  candidate: ContractBindingCandidate,
): Promise<{
  verified: true;
  ledger: number;
  escrowScVal: xdr.ScVal;
}> {
  const pins = getActiveEscrowPins();
  assertValidContractId(candidate.escrowContractId, "escrow contract");
  assertValidContractId(candidate.releaseRouteId, "release route");
  assertValidContractId(candidate.resolutionRouteId, "resolution route");
  assertValidAddress(candidate.adminAddress, "admin");
  assertValidAddress(candidate.feeAddress, "fee sink");

  if (candidate.asset !== pins.usdcSac) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      `Only pinned Circle ${escrowNetworkLabel(pins)} USDC is supported`,
    );
  }
  const distinctCore = [
    candidate.escrowContractId,
    candidate.releaseRouteId,
    candidate.resolutionRouteId,
    candidate.adminAddress,
    candidate.feeAddress,
    candidate.creatorAddress,
    candidate.clientAddress,
    candidate.resolverAddress,
  ];
  if (new Set(distinctCore).size !== distinctCore.length) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Escrow contracts and roles must be mutually distinct",
    );
  }

  const net = await server.getNetwork();
  if (net.passphrase !== pins.network) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      `Connected RPC is not ${escrowNetworkLabel(pins)}`,
    );
  }

  const escrowDataKeyObj = escrowDataKey(candidate.escrowContractId);
  const res = await server.getLedgerEntries(
    new Contract(candidate.escrowContractId).getFootprint(),
    new Contract(candidate.releaseRouteId).getFootprint(),
    new Contract(candidate.resolutionRouteId).getFootprint(),
    new Contract(pins.usdcSac).getFootprint(),
    escrowDataKeyObj,
  );

  const escrowInst = readInstance(res.entries, candidate.escrowContractId);
  const releaseInst = readInstance(res.entries, candidate.releaseRouteId);
  const resolutionInst = readInstance(res.entries, candidate.resolutionRouteId);
  const usdcInst = readInstance(res.entries, pins.usdcSac);

  if (!escrowInst || !releaseInst || !resolutionInst || !usdcInst) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      `One or more escrow contract instances were not found on ${escrowNetworkLabel(pins)}`,
    );
  }
  if (usdcInst.executable.type !== "contractExecutableStellarAsset") {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Pinned USDC contract is not a Stellar Asset Contract",
    );
  }
  if (readWasmHash(escrowInst) !== pins.trustlessWorkV2Wasm) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Escrow WASM hash does not match pinned Trustless Work V2",
    );
  }
  if (readWasmHash(releaseInst) !== pins.releaseRouteWasm) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Release route WASM hash does not match pinned build",
    );
  }
  if (readWasmHash(resolutionInst) !== pins.resolutionRouteWasm) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Resolution route WASM hash does not match pinned build",
    );
  }

  const releaseCfg = findInstanceConfig(releaseInst);
  const resolutionCfg = findInstanceConfig(resolutionInst);
  if (
    !releaseCfg ||
    String(releaseCfg.escrow) !== candidate.escrowContractId ||
    String(releaseCfg.asset) !== candidate.asset ||
    String(releaseCfg.trustless_work_fee) !== candidate.feeAddress ||
    String(releaseCfg.client) !== candidate.clientAddress ||
    !splitsMatch(releaseCfg.splits, candidate.milestones)
  ) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Release route configuration does not match accepted agreement terms",
    );
  }
  if (
    !resolutionCfg ||
    String(resolutionCfg.escrow) !== candidate.escrowContractId ||
    String(resolutionCfg.asset) !== candidate.asset ||
    String(resolutionCfg.trustless_work_fee) !== candidate.feeAddress ||
    String(resolutionCfg.client) !== candidate.clientAddress ||
    String(resolutionCfg.resolver) !== candidate.resolverAddress ||
    !splitsMatch(resolutionCfg.splits, candidate.milestones)
  ) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Resolution route configuration does not match accepted agreement terms",
    );
  }

  const dataEntryXdr = escrowDataKeyObj.toXDR("base64");
  const dataEntry = res.entries.find(
    (e) => e.key.toXDR("base64") === dataEntryXdr,
  );
  if (!dataEntry || dataEntry.val.type !== "contractData") {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Escrow state entry was not found on Testnet",
    );
  }
  const escrowScVal = dataEntry.val.contractData.val;
  const escrowObj = scValToNative(escrowScVal) as {
    platform_fee?: unknown;
    trustline?: { address?: unknown };
    roles?: {
      admin?: unknown;
      approvers?: unknown;
      service_providers?: unknown;
      release_signers?: unknown;
      dispute_resolvers?: unknown;
    };
    milestones?: { amount?: unknown; receiver?: unknown }[];
  };

  if (
    Number(escrowObj.platform_fee) !== 0 ||
    String(escrowObj.trustline?.address) !== candidate.asset
  ) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Escrow platform fee or asset does not match Testnet pilot terms",
    );
  }
  const roles = escrowObj.roles;
  const singleEq = (list: unknown, expected: string) =>
    Array.isArray(list) && list.length === 1 && String(list[0]) === expected;
  if (
    !roles ||
    String(roles.admin) !== candidate.adminAddress ||
    !singleEq(roles.approvers, candidate.clientAddress) ||
    !singleEq(roles.service_providers, candidate.creatorAddress) ||
    !singleEq(roles.release_signers, candidate.releaseRouteId) ||
    !singleEq(roles.dispute_resolvers, candidate.resolutionRouteId)
  ) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Escrow roles do not match pinned routes and participants",
    );
  }
  if (
    !Array.isArray(escrowObj.milestones) ||
    escrowObj.milestones.length !== candidate.milestones.length
  ) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Escrow milestone count mismatch",
    );
  }
  for (let i = 0; i < candidate.milestones.length; i += 1) {
    const onChainMs = escrowObj.milestones[i]!;
    const expectedMs = candidate.milestones[i]!;
    if (
      toBigInt(onChainMs.amount, `milestone ${i} amount`) !==
        BigInt(expectedMs.amount) ||
      String(onChainMs.receiver) !== candidate.releaseRouteId
    ) {
      throw new ProtectedEscrowError(
        "PIN_MISMATCH",
        `Escrow milestone ${i} amount or receiver mismatch`,
      );
    }
  }

  return { verified: true, ledger: res.latestLedger, escrowScVal };
}

export function bindingFromView(
  agreement: EscrowAgreementView,
): ContractBindingCandidate {
  if (
    !agreement.escrowContractId ||
    !agreement.releaseRouteId ||
    !agreement.resolutionRouteId ||
    !agreement.adminAddress ||
    !agreement.feeAddress ||
    !agreement.creatorAddress ||
    !agreement.clientAddress ||
    !agreement.resolverAddress
  ) {
    throw new ProtectedEscrowError(
      "INVALID_TERMS",
      "Agreement contracts are not bound yet",
    );
  }
  return {
    escrowContractId: agreement.escrowContractId,
    releaseRouteId: agreement.releaseRouteId,
    resolutionRouteId: agreement.resolutionRouteId,
    adminAddress: agreement.adminAddress,
    feeAddress: agreement.feeAddress,
    asset: agreement.asset,
    creatorAddress: agreement.creatorAddress,
    clientAddress: agreement.clientAddress,
    resolverAddress: agreement.resolverAddress,
    milestones: agreement.milestones.map((ms) => ({
      amount: ms.amount,
      recipients: ms.recipients ?? [],
    })),
  };
}

function toRecipients(
  recipients: { address: string; bps: number }[],
): Recipient[] {
  return recipients.map((r) => ({ address: r.address, bps: BigInt(r.bps) }));
}

export async function prepareEscrowAction(
  server: EscrowRpc,
  agreement: EscrowAgreementView,
  req: EscrowPrepareActionInput,
): Promise<PreparedEscrowAction> {
  assertValidAddress(req.actor, "actor");
  const candidate = bindingFromView(agreement);
  const pin = await verifyAgreementContracts(server, candidate);

  let targetContract: string;
  let targetFunction: string;
  let callArgs: xdr.ScVal[];
  let releaseBreakdown: PreparedEscrowAction["releaseBreakdown"];
  let resolutionBreakdown: PreparedEscrowAction["resolutionBreakdown"];
  let multisigRequired: true | undefined;
  let disclosure: string | undefined;

  switch (req.action) {
    case "fund": {
      if (req.actor !== candidate.clientAddress) {
        throw new ProtectedEscrowError(
          "ROLE_MISMATCH",
          "Only the designated client may fund the escrow",
        );
      }
      if (agreement.status !== "awaiting_funding") {
        throw new ProtectedEscrowError(
          "INVALID_TERMS",
          "Agreement is not awaiting funding",
        );
      }
      const remaining =
        BigInt(agreement.principal) - BigInt(agreement.fundedAmount);
      if (req.amount <= 0n || req.amount > remaining) {
        throw new ProtectedEscrowError(
          "INVALID_TERMS",
          "Funding amount exceeds remaining principal",
        );
      }
      targetContract = candidate.escrowContractId;
      targetFunction = "fund_escrow";
      callArgs = [
        new Address(req.actor).toScVal(),
        pin.escrowScVal,
        nativeToScVal(req.amount, { type: "i128" }),
      ];
      disclosure = LOCK_RISK_DISCLOSURE;
      break;
    }

    case "deliver": {
      if (req.actor !== candidate.creatorAddress) {
        throw new ProtectedEscrowError(
          "ROLE_MISMATCH",
          "Only the creator may record delivery on-chain",
        );
      }
      const ms = agreement.milestones.find(
        (m) => m.index === req.milestoneIndex,
      );
      if (!ms) {
        throw new ProtectedEscrowError("INVALID_TERMS", "Milestone not found");
      }
      targetContract = candidate.escrowContractId;
      targetFunction = "change_milestone_status";
      const updateMap = xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("milestone_index", { type: "symbol" }),
          val: nativeToScVal(req.milestoneIndex, { type: "u32" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("new_evidence", { type: "symbol" }),
          val: nativeToScVal(req.evidenceRef, { type: "string" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("new_status", { type: "symbol" }),
          val: nativeToScVal("Delivered", { type: "string" }),
        }),
      ]);
      callArgs = [
        xdr.ScVal.scvVec([updateMap]),
        new Address(req.actor).toScVal(),
      ];
      break;
    }

    case "approve": {
      if (req.actor !== candidate.clientAddress) {
        throw new ProtectedEscrowError(
          "ROLE_MISMATCH",
          "Only the designated client may approve delivery",
        );
      }
      const ms = agreement.milestones.find(
        (m) => m.index === req.milestoneIndex,
      );
      if (!ms || (ms.status !== "review" && ms.status !== "overdue")) {
        throw new ProtectedEscrowError(
          "INVALID_TERMS",
          "Milestone is not awaiting approval",
        );
      }
      targetContract = candidate.escrowContractId;
      targetFunction = "approve_milestones";
      callArgs = [
        xdr.ScVal.scvVec([nativeToScVal(req.milestoneIndex, { type: "u32" })]),
        new Address(req.actor).toScVal(),
      ];
      break;
    }

    case "release": {
      if (req.actor !== candidate.clientAddress) {
        throw new ProtectedEscrowError(
          "ROLE_MISMATCH",
          "Only the designated client may release funds",
        );
      }
      const ms = agreement.milestones.find(
        (m) => m.index === req.milestoneIndex,
      );
      if (!ms || ms.status !== "approved" || !ms.recipients) {
        throw new ProtectedEscrowError(
          "INVALID_TERMS",
          "Milestone must be approved before release",
        );
      }
      const breakdown = calculateProtectedRelease(
        BigInt(ms.amount),
        BigInt(agreement.feeBps),
        toRecipients(ms.recipients),
      );
      targetContract = candidate.releaseRouteId;
      targetFunction = "release";
      callArgs = [
        nativeToScVal(req.milestoneIndex, { type: "u32" }),
        nativeToScVal(breakdown.teamNet, { type: "i128" }),
      ];
      releaseBreakdown = serializeReleaseBreakdown(breakdown);
      break;
    }

    case "dispute": {
      if (
        req.actor !== candidate.creatorAddress &&
        req.actor !== candidate.clientAddress
      ) {
        throw new ProtectedEscrowError(
          "ROLE_MISMATCH",
          "Only creator or client may open a dispute",
        );
      }
      const ms = agreement.milestones.find(
        (m) => m.index === req.milestoneIndex,
      );
      if (
        !ms ||
        !["ready", "review", "changes", "overdue", "approved"].includes(
          ms.status,
        )
      ) {
        throw new ProtectedEscrowError(
          "INVALID_TERMS",
          "Milestone cannot be disputed in its current state",
        );
      }
      targetContract = candidate.escrowContractId;
      targetFunction = "dispute_milestones";
      callArgs = [
        new Address(req.actor).toScVal(),
        xdr.ScVal.scvVec([nativeToScVal(req.milestoneIndex, { type: "u32" })]),
        nativeToScVal(req.reason.trim(), { type: "string" }),
      ];
      break;
    }

    case "resolve": {
      if (req.actor !== candidate.resolverAddress) {
        throw new ProtectedEscrowError(
          "ROLE_MISMATCH",
          "Only the designated resolver may resolve a dispute",
        );
      }
      const ms = agreement.milestones.find(
        (m) => m.index === req.milestoneIndex,
      );
      if (!ms || ms.status !== "disputed" || !ms.recipients) {
        throw new ProtectedEscrowError(
          "INVALID_TERMS",
          "Milestone is not currently disputed",
        );
      }
      const breakdown = calculateProtectedResolution(
        BigInt(ms.amount),
        req.clientGross,
        req.teamGross,
        BigInt(agreement.feeBps),
        toRecipients(ms.recipients),
      );
      targetContract = candidate.resolutionRouteId;
      targetFunction = "resolve";
      callArgs = [
        nativeToScVal(req.milestoneIndex, { type: "u32" }),
        nativeToScVal(breakdown.clientGross, { type: "i128" }),
        nativeToScVal(breakdown.teamGross, { type: "i128" }),
        nativeToScVal(breakdown.teamNet, { type: "i128" }),
      ];
      resolutionBreakdown = serializeResolutionBreakdown(breakdown);
      multisigRequired = true;
      break;
    }

    case "withdraw_excess": {
      if (req.actor !== candidate.resolverAddress) {
        throw new ProtectedEscrowError(
          "ROLE_MISMATCH",
          "Only the designated resolver may return excess deposits",
        );
      }
      const allTerminal = agreement.milestones.every(
        (m) => m.status === "released" || m.status === "resolved",
      );
      const excess = BigInt(agreement.excessAmount);
      if (!allTerminal || req.amount <= 0n || req.amount > excess) {
        throw new ProtectedEscrowError(
          "INVALID_TERMS",
          "Excess withdrawal requires terminal milestones and valid excess amount",
        );
      }
      targetContract = candidate.resolutionRouteId;
      targetFunction = "withdraw_excess";
      callArgs = [nativeToScVal(req.amount, { type: "i128" })];
      multisigRequired = true;
      break;
    }
  }

  const pins = getActiveEscrowPins();
  const account = await server.getAccount(req.actor);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: pins.network,
  })
    .addOperation(
      new Contract(targetContract).call(targetFunction, ...callArgs),
    )
    .setTimeout(300)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new ProtectedEscrowError(
      "SIMULATION_FAILED",
      `Transaction simulation failed: ${sim.error}`,
    );
  }
  const assembled = rpc.assembleTransaction(tx, sim).build();
  const out: PreparedEscrowAction = {
    action: req.action,
    targetContract,
    targetFunction,
    xdr: assembled.toXDR(),
    txHash: bytesToHex(assembled.hash()),
    networkFeeStroops: BigInt(assembled.fee).toString(),
    novoFeeStroops: "0",
  };
  if (releaseBreakdown !== undefined) out.releaseBreakdown = releaseBreakdown;
  if (resolutionBreakdown !== undefined) {
    out.resolutionBreakdown = resolutionBreakdown;
  }
  if (multisigRequired !== undefined) out.multisigRequired = multisigRequired;
  if (disclosure !== undefined) out.disclosure = disclosure;
  return out;
}

export function expectedTargetForAction(
  agreement: EscrowAgreementView,
  action: EscrowPrepareActionInput["action"],
): { contractId: string; fnName: string } {
  const c = bindingFromView(agreement);
  switch (action) {
    case "fund":
      return { contractId: c.escrowContractId, fnName: "fund_escrow" };
    case "deliver":
      return {
        contractId: c.escrowContractId,
        fnName: "change_milestone_status",
      };
    case "approve":
      return { contractId: c.escrowContractId, fnName: "approve_milestones" };
    case "release":
      return { contractId: c.releaseRouteId, fnName: "release" };
    case "dispute":
      return { contractId: c.escrowContractId, fnName: "dispute_milestones" };
    case "resolve":
      return { contractId: c.resolutionRouteId, fnName: "resolve" };
    case "withdraw_excess":
      return {
        contractId: c.resolutionRouteId,
        fnName: "withdraw_excess",
      };
  }
}

export function verifySignedEscrowEnvelope(
  signedXdr: string,
  expected: {
    actor: string;
    contractId: string;
    fnName: string;
  },
): string {
  const pins = getActiveEscrowPins();
  let tx: unknown;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, pins.network);
  } catch {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Invalid transaction envelope",
    );
  }
  if (!(tx instanceof Transaction)) {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Expected a Stellar transaction envelope",
    );
  }
  if (tx.source !== expected.actor) {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Transaction source does not match authenticated actor",
    );
  }
  if (tx.operations.length !== 1) {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Expected a single escrow operation",
    );
  }
  const op = tx.operations[0];
  if (
    !op ||
    op.type !== "invokeHostFunction" ||
    op.func.type !== "hostFunctionTypeInvokeContract"
  ) {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Expected a contract invocation",
    );
  }
  const invoke = op.func.invokeContract;
  const target = Address.fromScAddress(invoke.contractAddress).toString();
  if (target !== expected.contractId) {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Unexpected target contract",
    );
  }
  if (decodeXdrString(invoke.functionName) !== expected.fnName) {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Unexpected contract function",
    );
  }
  return bytesToHex(tx.hash());
}

export async function submitEscrowEnvelope(
  server: EscrowRpc,
  signedXdr: string,
): Promise<
  | { status: "confirmed"; txHash: string; ledger: number }
  | { status: "pending"; txHash: string }
  | { status: "failed"; txHash: string; error: string }
> {
  const pins = getActiveEscrowPins();
  const tx = TransactionBuilder.fromXDR(signedXdr, pins.network);
  const send = await server.sendTransaction(tx);
  if (send.status === "ERROR" || send.status === "TRY_AGAIN_LATER") {
    return {
      status: "failed",
      txHash: send.hash,
      error: `Network rejected transaction (${send.status})`,
    };
  }
  if (send.status === "DUPLICATE") {
    const polled = await server.pollTransaction(send.hash, { attempts: 3 });
    if (polled.status === "SUCCESS") {
      return {
        status: "confirmed",
        txHash: send.hash,
        ledger: polled.ledger,
      };
    }
    if (polled.status === "FAILED") {
      return {
        status: "failed",
        txHash: send.hash,
        error: `Transaction failed on ${escrowNetworkLabel(pins)}`,
      };
    }
    return { status: "pending", txHash: send.hash };
  }
  const polled = await server.pollTransaction(send.hash, { attempts: 10 });
  if (polled.status === "SUCCESS") {
    return { status: "confirmed", txHash: send.hash, ledger: polled.ledger };
  }
  if (polled.status === "FAILED") {
    return {
      status: "failed",
      txHash: send.hash,
      error: `Transaction failed on ${escrowNetworkLabel(pins)}`,
    };
  }
  return { status: "pending", txHash: send.hash };
}

export type EscrowDeployStep =
  | "deploy_escrow"
  | "deploy_release"
  | "deploy_resolution"
  | "initialize_escrow";

export type EscrowDeployProgress = {
  escrowContractId: string;
  releaseRouteId: string;
  resolutionRouteId: string;
  steps: Record<EscrowDeployStep, boolean>;
  defaultFeeAddress?: string;
};

export type PreparedEscrowDeploy = {
  step: EscrowDeployStep;
  xdr: string;
  txHash: string;
  networkFeeStroops: string;
  novoFeeStroops: "0";
  escrowContractId: string;
  releaseRouteId: string;
  resolutionRouteId: string;
};

function saltFor(agreementId: string, suffix: string): Buffer {
  return Buffer.from(
    hash(Buffer.from(`novo:escrow:v1:${agreementId}:${suffix}`, "utf8")),
  );
}

function deriveContractId(deployer: string, salt: Buffer): string {
  const pins = getActiveEscrowPins();
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(pins.network)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: new Address(deployer).toScAddress(),
          salt,
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXDR()));
}

export function deriveEscrowDeploymentIds(
  agreementId: string,
  creatorAddress: string,
) {
  if (!StrKey.isValidEd25519PublicKey(creatorAddress)) {
    throw new ProtectedEscrowError(
      "INVALID_TERMS",
      "Creator address must be a valid Stellar public key (G…)",
    );
  }
  const salts = {
    escrow: saltFor(agreementId, "escrow"),
    release: saltFor(agreementId, "release"),
    resolution: saltFor(agreementId, "resolution"),
  };
  return {
    escrowContractId: deriveContractId(creatorAddress, salts.escrow),
    releaseRouteId: deriveContractId(creatorAddress, salts.release),
    resolutionRouteId: deriveContractId(creatorAddress, salts.resolution),
    salts,
  };
}

function makeDeploySplitsScVal(
  milestones: { recipients?: { address: string; bps: number }[] }[],
): xdr.ScVal {
  return xdr.ScVal.scvVec(
    milestones.map((ms) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("recipients", { type: "symbol" }),
          val: xdr.ScVal.scvVec(
            (ms.recipients ?? []).map((r) =>
              xdr.ScVal.scvVec([
                new Address(r.address).toScVal(),
                nativeToScVal(r.bps, { type: "u32" }),
              ]),
            ),
          ),
        }),
      ]),
    ),
  );
}

function buildEscrowPropertiesScVal(input: {
  agreementId: string;
  title: string;
  creatorAddress: string;
  clientAddress: string;
  releaseRouteId: string;
  resolutionRouteId: string;
  milestones: { title: string; amount: string }[];
}): xdr.ScVal {
  const milestonesVal = xdr.ScVal.scvVec(
    input.milestones.map((ms) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("amount", { type: "symbol" }),
          val: nativeToScVal(BigInt(ms.amount), { type: "i128" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("approvals", { type: "symbol" }),
          val: xdr.ScVal.scvMap([
            new xdr.ScMapEntry({
              key: nativeToScVal("approval_count", { type: "symbol" }),
              val: nativeToScVal(0, { type: "u32" }),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("approved_by", { type: "symbol" }),
              val: xdr.ScVal.scvVec([]),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("target", { type: "symbol" }),
              val: nativeToScVal(1, { type: "u32" }),
            }),
          ]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("description", { type: "symbol" }),
          val: nativeToScVal(ms.title, { type: "string" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("dispute", { type: "symbol" }),
          val: xdr.ScVal.scvMap([
            new xdr.ScMapEntry({
              key: nativeToScVal("is_disputed", { type: "symbol" }),
              val: xdr.ScVal.scvBool(false),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("reason", { type: "symbol" }),
              val: nativeToScVal("", { type: "string" }),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("resolved", { type: "symbol" }),
              val: xdr.ScVal.scvBool(false),
            }),
          ]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("evidence", { type: "symbol" }),
          val: nativeToScVal("", { type: "string" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("receiver", { type: "symbol" }),
          val: new Address(input.releaseRouteId).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("released", { type: "symbol" }),
          val: xdr.ScVal.scvBool(false),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("status", { type: "symbol" }),
          val: nativeToScVal("Pending", { type: "string" }),
        }),
      ]),
    ),
  );

  const rolesVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("admin", { type: "symbol" }),
      val: new Address(input.creatorAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("approvers", { type: "symbol" }),
      val: xdr.ScVal.scvVec([new Address(input.clientAddress).toScVal()]),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("dispute_resolvers", { type: "symbol" }),
      val: xdr.ScVal.scvVec([new Address(input.resolutionRouteId).toScVal()]),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("observers", { type: "symbol" }),
      val: xdr.ScVal.scvVec([]),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("platform", { type: "symbol" }),
      val: new Address(input.creatorAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("release_signers", { type: "symbol" }),
      val: xdr.ScVal.scvVec([new Address(input.releaseRouteId).toScVal()]),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("service_providers", { type: "symbol" }),
      val: xdr.ScVal.scvVec([new Address(input.creatorAddress).toScVal()]),
    }),
  ]);

  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("description", { type: "symbol" }),
      val: nativeToScVal("Novo protected escrow", { type: "string" }),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("engagement_id", { type: "symbol" }),
      val: nativeToScVal(input.agreementId, { type: "string" }),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("milestones", { type: "symbol" }),
      val: milestonesVal,
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("platform_fee", { type: "symbol" }),
      val: nativeToScVal(0, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("receiver_memo", { type: "symbol" }),
      val: nativeToScVal(0, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("roles", { type: "symbol" }),
      val: rolesVal,
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("title", { type: "symbol" }),
      val: nativeToScVal(input.title, { type: "string" }),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("trustline", { type: "symbol" }),
      val: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("address", { type: "symbol" }),
          val: new Address(getActiveEscrowPins().usdcSac).toScVal(),
        }),
      ]),
    }),
  ]);
}

function pinnedWasmForDeployStep(
  step: Exclude<EscrowDeployStep, "initialize_escrow">,
): string {
  const pins = getActiveEscrowPins();
  switch (step) {
    case "deploy_escrow":
      return pins.trustlessWorkV2Wasm;
    case "deploy_release":
      return pins.releaseRouteWasm;
    case "deploy_resolution":
      return pins.resolutionRouteWasm;
  }
}

export async function inspectDeployProgress(
  server: Pick<EscrowRpc, "getNetwork" | "getLedgerEntries">,
  agreement: EscrowAgreementView,
  defaultFeeAddress?: string,
): Promise<EscrowDeployProgress> {
  if (!agreement.creatorAddress) {
    throw new ProtectedEscrowError(
      "INVALID_TERMS",
      "Agreement creator missing",
    );
  }
  const pins = getActiveEscrowPins();
  const { passphrase } = await server.getNetwork();
  if (passphrase !== pins.network) {
    throw new ProtectedEscrowError("PIN_MISMATCH", "Wrong Stellar network");
  }
  const derived = deriveEscrowDeploymentIds(
    agreement.id,
    agreement.creatorAddress,
  );
  const escrowKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Contract(derived.escrowContractId).address().toScAddress(),
      key: xdr.ScVal.scvVec([nativeToScVal("Escrow", { type: "symbol" })]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const res = await server.getLedgerEntries(
    new Contract(derived.escrowContractId).getFootprint(),
    new Contract(derived.releaseRouteId).getFootprint(),
    new Contract(derived.resolutionRouteId).getFootprint(),
    escrowKey,
  );
  const escrowInst = readInstance(res.entries, derived.escrowContractId);
  const releaseInst = readInstance(res.entries, derived.releaseRouteId);
  const resolutionInst = readInstance(res.entries, derived.resolutionRouteId);
  const escrowKeyXdr = escrowKey.toXDR("base64");
  const initialized = res.entries.some(
    (e) =>
      e.key.toXDR("base64") === escrowKeyXdr && e.val.type === "contractData",
  );
  const out: EscrowDeployProgress = {
    escrowContractId: derived.escrowContractId,
    releaseRouteId: derived.releaseRouteId,
    resolutionRouteId: derived.resolutionRouteId,
    steps: {
      deploy_escrow:
        Boolean(escrowInst) &&
        readWasmHash(escrowInst!) === pins.trustlessWorkV2Wasm,
      deploy_release:
        Boolean(releaseInst) &&
        readWasmHash(releaseInst!) === pins.releaseRouteWasm,
      deploy_resolution:
        Boolean(resolutionInst) &&
        readWasmHash(resolutionInst!) === pins.resolutionRouteWasm,
      initialize_escrow: initialized,
    },
  };
  if (defaultFeeAddress && StrKey.isValidEd25519PublicKey(defaultFeeAddress)) {
    out.defaultFeeAddress = defaultFeeAddress;
  }
  return out;
}

export async function prepareEscrowDeployStep(
  server: EscrowRpc,
  agreement: EscrowAgreementView,
  input: { actor: string; step: EscrowDeployStep; feeAddress: string },
): Promise<PreparedEscrowDeploy> {
  if (agreement.status !== "accepted") {
    throw new ProtectedEscrowError(
      "INVALID_TERMS",
      "Agreement must be accepted before deployment",
    );
  }
  if (!agreement.creatorAddress || input.actor !== agreement.creatorAddress) {
    throw new ProtectedEscrowError(
      "ROLE_MISMATCH",
      "Only the agreement creator may deploy escrow contracts",
    );
  }
  if (!agreement.clientAddress || !agreement.resolverAddress) {
    throw new ProtectedEscrowError("INVALID_TERMS", "Agreement roles missing");
  }
  const feeAddress = input.feeAddress.trim();
  if (!StrKey.isValidEd25519PublicKey(feeAddress)) {
    throw new ProtectedEscrowError(
      "INVALID_TERMS",
      "Trustless Work fee address must be a valid Stellar public key (G…)",
    );
  }
  const pins = getActiveEscrowPins();
  const forbidden = new Set<string>([
    agreement.creatorAddress,
    agreement.clientAddress,
    agreement.resolverAddress,
    pins.usdcSac,
  ]);
  for (const ms of agreement.milestones) {
    for (const r of ms.recipients ?? []) {
      forbidden.add(r.address);
    }
  }
  if (forbidden.has(feeAddress)) {
    throw new ProtectedEscrowError(
      "INVALID_TERMS",
      "Fee address must be distinct from creator, client, resolver, asset, and payout recipients",
    );
  }
  const { passphrase } = await server.getNetwork();
  if (passphrase !== pins.network) {
    throw new ProtectedEscrowError("PIN_MISMATCH", "Wrong Stellar network");
  }

  const derived = deriveEscrowDeploymentIds(agreement.id, input.actor);
  let op: xdr.Operation;
  switch (input.step) {
    case "deploy_escrow": {
      const wasmBytes = Buffer.from(pins.trustlessWorkV2Wasm, "hex");
      op = Operation.createCustomContract({
        address: new Address(input.actor),
        wasmHash: wasmBytes,
        salt: derived.salts.escrow,
        constructorArgs: [
          new Address(input.actor).toScVal(),
          xdr.ScVal.scvBytes(wasmBytes),
        ],
      });
      break;
    }
    case "deploy_release": {
      op = Operation.createCustomContract({
        address: new Address(input.actor),
        wasmHash: Buffer.from(pins.releaseRouteWasm, "hex"),
        salt: derived.salts.release,
        constructorArgs: [
          new Address(derived.escrowContractId).toScVal(),
          new Address(pins.usdcSac).toScVal(),
          new Address(feeAddress).toScVal(),
          new Address(agreement.clientAddress).toScVal(),
          makeDeploySplitsScVal(agreement.milestones),
        ],
      });
      break;
    }
    case "deploy_resolution": {
      op = Operation.createCustomContract({
        address: new Address(input.actor),
        wasmHash: Buffer.from(pins.resolutionRouteWasm, "hex"),
        salt: derived.salts.resolution,
        constructorArgs: [
          new Address(derived.escrowContractId).toScVal(),
          new Address(pins.usdcSac).toScVal(),
          new Address(feeAddress).toScVal(),
          new Address(agreement.clientAddress).toScVal(),
          new Address(agreement.resolverAddress).toScVal(),
          makeDeploySplitsScVal(agreement.milestones),
        ],
      });
      break;
    }
    case "initialize_escrow": {
      op = new Contract(derived.escrowContractId).call(
        "initialize_escrow",
        buildEscrowPropertiesScVal({
          agreementId: agreement.id,
          title: agreement.title,
          creatorAddress: input.actor,
          clientAddress: agreement.clientAddress,
          releaseRouteId: derived.releaseRouteId,
          resolutionRouteId: derived.resolutionRouteId,
          milestones: agreement.milestones.map((ms) => ({
            title: ms.title,
            amount: ms.amount,
          })),
        }),
      );
      break;
    }
  }

  const account = await server.getAccount(input.actor);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: pins.network,
  })
    .addOperation(op)
    .setTimeout(300)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new ProtectedEscrowError(
      "SIMULATION_FAILED",
      `Deployment simulation failed: ${sim.error}`,
    );
  }
  const assembled = rpc.assembleTransaction(tx, sim).build();
  return {
    step: input.step,
    xdr: assembled.toXDR(),
    txHash: bytesToHex(assembled.hash()),
    networkFeeStroops: assembled.fee,
    novoFeeStroops: "0",
    escrowContractId: derived.escrowContractId,
    releaseRouteId: derived.releaseRouteId,
    resolutionRouteId: derived.resolutionRouteId,
  };
}

export function verifySignedDeployEnvelope(
  signedXdr: string,
  expected: { actor: string; step: EscrowDeployStep; agreementId: string },
): string {
  const pins = getActiveEscrowPins();
  let tx: Transaction;
  try {
    tx = new Transaction(signedXdr, pins.network);
  } catch {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Invalid signed transaction envelope",
    );
  }
  if (tx.source !== expected.actor) {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Transaction source does not match authenticated creator",
    );
  }
  if (tx.operations.length !== 1) {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Expected a single deployment operation",
    );
  }
  const op = tx.operations[0];
  if (!op || op.type !== "invokeHostFunction") {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Expected a Soroban host function operation",
    );
  }
  const derived = deriveEscrowDeploymentIds(
    expected.agreementId,
    expected.actor,
  );
  if (expected.step === "initialize_escrow") {
    if (op.func.type !== "hostFunctionTypeInvokeContract") {
      throw new ProtectedEscrowError(
        "ENVELOPE_MISMATCH",
        "Expected initialize_escrow invocation",
      );
    }
    const invoke = op.func.invokeContract;
    const target = Address.fromScAddress(invoke.contractAddress).toString();
    if (
      target !== derived.escrowContractId ||
      decodeXdrString(invoke.functionName) !== "initialize_escrow"
    ) {
      throw new ProtectedEscrowError(
        "ENVELOPE_MISMATCH",
        "Unexpected contract or function for initialize_escrow",
      );
    }
    return bytesToHex(tx.hash());
  }

  if (op.func.type !== "hostFunctionTypeCreateContractV2") {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Expected contract deployment operation",
    );
  }
  const create = op.func.createContractV2;
  if (create.contractIdPreimage.type !== "contractIdPreimageFromAddress") {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Unexpected contract ID preimage",
    );
  }
  const fromAddr = create.contractIdPreimage.fromAddress;
  const deployer = Address.fromScAddress(fromAddr.address).toString();
  const expectedSalt =
    expected.step === "deploy_escrow"
      ? derived.salts.escrow
      : expected.step === "deploy_release"
        ? derived.salts.release
        : derived.salts.resolution;
  if (
    deployer !== expected.actor ||
    bytesToHex(fromAddr.salt.value) !== bytesToHex(expectedSalt)
  ) {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Deployment address or salt does not match agreement",
    );
  }
  if (
    create.executable.type !== "contractExecutableWasm" ||
    bytesToHex(create.executable.wasmHash.value) !==
      pinnedWasmForDeployStep(expected.step)
  ) {
    throw new ProtectedEscrowError(
      "ENVELOPE_MISMATCH",
      "Deployment WASM hash does not match pinned Testnet artifact",
    );
  }
  return bytesToHex(tx.hash());
}
