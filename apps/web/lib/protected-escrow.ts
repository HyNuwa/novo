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
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

export const TESTNET_ESCROW_PINS = {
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
  return new rpc.Server(TESTNET_ESCROW_PINS.rpcUrl, { timeout: 15_000 });
}

export async function verifyAgreementContracts(
  server: Pick<EscrowRpc, "getNetwork" | "getLedgerEntries">,
  candidate: ContractBindingCandidate,
): Promise<{
  verified: true;
  ledger: number;
  escrowScVal: xdr.ScVal;
}> {
  assertValidContractId(candidate.escrowContractId, "escrow contract");
  assertValidContractId(candidate.releaseRouteId, "release route");
  assertValidContractId(candidate.resolutionRouteId, "resolution route");
  assertValidAddress(candidate.adminAddress, "admin");
  assertValidAddress(candidate.feeAddress, "fee sink");

  if (candidate.asset !== TESTNET_ESCROW_PINS.usdcSac) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Only pinned Circle Testnet USDC is supported",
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
  if (net.passphrase !== TESTNET_ESCROW_PINS.network) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Connected RPC is not Stellar Testnet",
    );
  }

  const escrowDataKeyObj = escrowDataKey(candidate.escrowContractId);
  const res = await server.getLedgerEntries(
    new Contract(candidate.escrowContractId).getFootprint(),
    new Contract(candidate.releaseRouteId).getFootprint(),
    new Contract(candidate.resolutionRouteId).getFootprint(),
    new Contract(TESTNET_ESCROW_PINS.usdcSac).getFootprint(),
    escrowDataKeyObj,
  );

  const escrowInst = readInstance(res.entries, candidate.escrowContractId);
  const releaseInst = readInstance(res.entries, candidate.releaseRouteId);
  const resolutionInst = readInstance(res.entries, candidate.resolutionRouteId);
  const usdcInst = readInstance(res.entries, TESTNET_ESCROW_PINS.usdcSac);

  if (!escrowInst || !releaseInst || !resolutionInst || !usdcInst) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "One or more escrow contract instances were not found on Testnet",
    );
  }
  if (usdcInst.executable.type !== "contractExecutableStellarAsset") {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Pinned USDC contract is not a Stellar Asset Contract",
    );
  }
  if (readWasmHash(escrowInst) !== TESTNET_ESCROW_PINS.trustlessWorkV2Wasm) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Escrow WASM hash does not match pinned Trustless Work V2",
    );
  }
  if (readWasmHash(releaseInst) !== TESTNET_ESCROW_PINS.releaseRouteWasm) {
    throw new ProtectedEscrowError(
      "PIN_MISMATCH",
      "Release route WASM hash does not match pinned build",
    );
  }
  if (
    readWasmHash(resolutionInst) !== TESTNET_ESCROW_PINS.resolutionRouteWasm
  ) {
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

  const account = await server.getAccount(req.actor);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: TESTNET_ESCROW_PINS.network,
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
  let tx: unknown;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, TESTNET_ESCROW_PINS.network);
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
  const tx = TransactionBuilder.fromXDR(signedXdr, TESTNET_ESCROW_PINS.network);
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
        error: "Transaction failed on Testnet",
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
      error: "Transaction failed on Testnet",
    };
  }
  return { status: "pending", txHash: send.hash };
}
