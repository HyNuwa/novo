import { vi } from "vitest";
import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  SorobanDataBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import { TESTNET_ESCROW_PINS } from "../lib/protected-escrow";

export function makeParticipants() {
  return {
    escrowContractId: Address.fromString(
      "CA4N6S3325DIVEO5WNWTHRJGEZHMDHGYJMQAYNMSUVP4SNQBCXLZ6MRW",
    ).toString(),
    releaseRouteId: Address.fromString(
      "CBLOMNZ3RMMYDB4JKZKZEWW2KSA3CVA23K47LRCCOG7YYXBHA5R4GYI3",
    ).toString(),
    resolutionRouteId: Address.fromString(
      "CAGKUV4F5LMUMVKLKBZNIKM5TYCNNMB5KSM6J33BG3I744EC3BR33LGA",
    ).toString(),
    adminAddress: Keypair.random().publicKey(),
    feeAddress: Keypair.random().publicKey(),
    creatorAddress: Keypair.random().publicKey(),
    clientAddress: Keypair.random().publicKey(),
    resolverAddress: Keypair.random().publicKey(),
    collabAddress: Keypair.random().publicKey(),
  };
}

function makeSplitsScVal(milestones) {
  return xdr.ScVal.scvVec(
    milestones.map((ms) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("recipients", { type: "symbol" }),
          val: xdr.ScVal.scvVec(
            ms.recipients.map((r) =>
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

function wasmInstance(contractId, wasmHex, storage = []) {
  return {
    key: new Contract(contractId).getFootprint(),
    val: xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({
        ext: xdr.ExtensionPoint.v0(),
        contract: new Contract(contractId).address().toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
        val: xdr.ScVal.scvContractInstance(
          new xdr.ScContractInstance({
            executable: xdr.ContractExecutable.contractExecutableWasm(
              new xdr.Hash(Buffer.from(wasmHex, "hex")),
            ),
            storage,
          }),
        ),
      }),
    ),
    liveUntilLedgerSeq: 7_000_000,
  };
}

function sacInstance() {
  return {
    key: new Contract(TESTNET_ESCROW_PINS.usdcSac).getFootprint(),
    val: xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({
        ext: xdr.ExtensionPoint.v0(),
        contract: new Contract(TESTNET_ESCROW_PINS.usdcSac)
          .address()
          .toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
        val: xdr.ScVal.scvContractInstance(
          new xdr.ScContractInstance({
            executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
            storage: [],
          }),
        ),
      }),
    ),
    liveUntilLedgerSeq: 9_000_000,
  };
}

export function buildMockRpc(p, milestones, overrides = {}) {
  const releaseCfgVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("asset", { type: "symbol" }),
      val: new Address(TESTNET_ESCROW_PINS.usdcSac).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("client", { type: "symbol" }),
      val: new Address(p.clientAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("escrow", { type: "symbol" }),
      val: new Address(p.escrowContractId).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("splits", { type: "symbol" }),
      val: makeSplitsScVal(milestones),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("trustless_work_fee", { type: "symbol" }),
      val: new Address(p.feeAddress).toScVal(),
    }),
  ]);
  const resolutionCfgVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("asset", { type: "symbol" }),
      val: new Address(TESTNET_ESCROW_PINS.usdcSac).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("client", { type: "symbol" }),
      val: new Address(p.clientAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("escrow", { type: "symbol" }),
      val: new Address(p.escrowContractId).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("resolver", { type: "symbol" }),
      val: new Address(overrides.routeResolver ?? p.resolverAddress).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("splits", { type: "symbol" }),
      val: makeSplitsScVal(milestones),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("trustless_work_fee", { type: "symbol" }),
      val: new Address(p.feeAddress).toScVal(),
    }),
  ]);

  const configKey = xdr.ScVal.scvVec([
    nativeToScVal("Config", { type: "symbol" }),
  ]);
  const escrowKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Contract(p.escrowContractId).address().toScAddress(),
      key: xdr.ScVal.scvVec([nativeToScVal("Escrow", { type: "symbol" })]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const escrowDataVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("milestones", { type: "symbol" }),
      val: xdr.ScVal.scvVec(
        milestones.map((ms) =>
          xdr.ScVal.scvMap([
            new xdr.ScMapEntry({
              key: nativeToScVal("amount", { type: "symbol" }),
              val: nativeToScVal(BigInt(ms.amount), { type: "i128" }),
            }),
            new xdr.ScMapEntry({
              key: nativeToScVal("receiver", { type: "symbol" }),
              val: new Address(
                overrides.receiver ?? p.releaseRouteId,
              ).toScVal(),
            }),
          ]),
        ),
      ),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("platform_fee", { type: "symbol" }),
      val: nativeToScVal(overrides.platformFee ?? 0, { type: "u32" }),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("roles", { type: "symbol" }),
      val: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("admin", { type: "symbol" }),
          val: new Address(p.adminAddress).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("approvers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(p.clientAddress).toScVal()]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("dispute_resolvers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(p.resolutionRouteId).toScVal()]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("release_signers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(p.releaseRouteId).toScVal()]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("service_providers", { type: "symbol" }),
          val: xdr.ScVal.scvVec([new Address(p.creatorAddress).toScVal()]),
        }),
      ]),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("trustline", { type: "symbol" }),
      val: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("address", { type: "symbol" }),
          val: new Address(TESTNET_ESCROW_PINS.usdcSac).toScVal(),
        }),
      ]),
    }),
  ]);

  const entries = [
    wasmInstance(
      p.escrowContractId,
      overrides.escrowWasm ?? TESTNET_ESCROW_PINS.trustlessWorkV2Wasm,
    ),
    wasmInstance(p.releaseRouteId, TESTNET_ESCROW_PINS.releaseRouteWasm, [
      new xdr.ScMapEntry({ key: configKey, val: releaseCfgVal }),
    ]),
    wasmInstance(p.resolutionRouteId, TESTNET_ESCROW_PINS.resolutionRouteWasm, [
      new xdr.ScMapEntry({ key: configKey, val: resolutionCfgVal }),
    ]),
    sacInstance(),
    {
      key: escrowKey,
      val: xdr.LedgerEntryData.contractData(
        new xdr.ContractDataEntry({
          ext: xdr.ExtensionPoint.v0(),
          contract: new Contract(p.escrowContractId).address().toScAddress(),
          key: xdr.ScVal.scvVec([nativeToScVal("Escrow", { type: "symbol" })]),
          durability: xdr.ContractDataDurability.persistent,
          val: escrowDataVal,
        }),
      ),
      liveUntilLedgerSeq: 7_000_000,
    },
  ];
  const byKey = new Map(entries.map((e) => [e.key.toXDR("base64"), e]));
  const txData = new xdr.SorobanTransactionData({
    ext: xdr.ExtensionPoint.v0(),
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
      instructions: 100_000,
      diskReadBytes: 0,
      writeBytes: 0,
    }),
    resourceFee: xdr.Int64.fromString("180000"),
  });

  return {
    getNetwork: vi.fn(async () => ({ passphrase: Networks.TESTNET })),
    getLedgerEntries: vi.fn(async (...keys) => ({
      latestLedger: 6_360_000,
      entries: keys.map((k) => byKey.get(k.toXDR("base64"))).filter(Boolean),
    })),
    getAccount: vi.fn(async (pub) => new Account(pub, "1")),
    simulateTransaction: vi.fn(async () => ({
      id: "sim-1",
      latestLedger: 6_360_000,
      events: [],
      transactionData: new SorobanDataBuilder(txData.toXDR("base64")),
      minResourceFee: "180000",
      _parsed: true,
      result: { auth: [], retval: xdr.ScVal.scvVoid() },
    })),
    sendTransaction: vi.fn(),
    pollTransaction: vi.fn(),
  };
}
