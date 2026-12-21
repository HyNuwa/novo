import {
  Contract,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { getActiveReconcilePin } from "./reconcile.ts";

export type Report = {
  ledger: number;
  lastId: number;
  remaining: Record<string, number>;
  issues: Record<string, string>;
};

function instanceOf(value?: xdr.LedgerEntryData) {
  if (
    value?.type === "contractData" &&
    value.contractData.val.type === "scvContractInstance"
  )
    return value.contractData.val.instance;
}

export async function inspectRetention(
  server?: Pick<rpc.Server, "getNetwork" | "getLedgerEntries">,
  // Link 1 is already confirmed. Never shrink the retained set on a reset.
  retained = 1,
): Promise<Report> {
  const pin = getActiveReconcilePin(process.env);
  const rpcServer = server ?? new rpc.Server(pin.rpcUrl, { timeout: 15000 });
  const contract = new Contract(pin.contractId);
  const asset = pin.usdcSac;
  const digest = pin.wasmDigest;
  if ((await rpcServer.getNetwork()).passphrase !== pin.network)
    throw Error("Wrong network");
  const report: Report = {
    ledger: 0,
    lastId: retained,
    remaining: {},
    issues: {},
  };
  let minimum = 0;
  async function batch(keys: Record<string, xdr.LedgerKey>) {
    const { entries, latestLedger } = await rpcServer.getLedgerEntries(
      ...Object.values(keys),
    );
    if (!Number.isSafeInteger(latestLedger) || latestLedger <= 0)
      throw Error("Invalid ledger");
    report.ledger = Math.max(report.ledger, latestLedger);
    const byKey = new Map(entries.map((e) => [e.key.toXDR("base64"), e]));
    const values = new Map<string, xdr.LedgerEntryData>();
    for (const [name, key] of Object.entries(keys)) {
      const entry = byKey.get(key.toXDR("base64"));
      if (name === "settings") {
        const config =
          entry?.val.type === "configSetting" ? entry.val.configSetting : null;
        if (config?.type !== "configSettingStateArchival")
          throw Error("Missing archival settings");
        minimum = config.stateArchivalSettings.minPersistentTtl;
        if (!Number.isSafeInteger(minimum) || minimum <= 0)
          throw Error("Invalid minimum TTL");
        continue;
      }
      if (!entry) {
        report.issues[name] = "missing";
        continue;
      }
      const until = entry.liveUntilLedgerSeq;
      if (until === undefined || !Number.isSafeInteger(until))
        throw Error("Unknown lifetime");
      const left = until - latestLedger;
      report.remaining[name] = left;
      if (left < minimum / 2)
        report.issues[name] = left <= 0 ? "expired" : "low";
      values.set(name, entry.val);
    }
    return values;
  }
  const core = await batch({
    settings: xdr.LedgerKey.configSetting(
      new xdr.LedgerKeyConfigSetting({
        configSettingId: xdr.ConfigSettingId.fromName(
          "configSettingStateArchival",
        ),
      }),
    ),
    instance: contract.getFootprint(),
    code: xdr.LedgerKey.contractCode(
      new xdr.LedgerKeyContractCode({ hash: Buffer.from(digest, "hex") }),
    ),
    usdc: new Contract(asset).getFootprint(),
  });
  if (
    core.has("usdc") &&
    instanceOf(core.get("usdc"))?.executable.type !==
      "contractExecutableStellarAsset"
  )
    report.issues.usdc = "mismatch";
  const instance = instanceOf(core.get("instance"));
  if (core.has("instance")) {
    const exe = instance?.executable;
    const config = new Map(
      instance?.storage?.map((p) => [
        String(scValToNative(p.key)),
        scValToNative(p.val),
      ]),
    );
    const last = config.get("LastId");
    if (
      exe?.type !== "contractExecutableWasm" ||
      Buffer.from(exe.wasmHash.value).toString("hex") !== digest ||
      config.get("Asset") !== asset
    )
      report.issues.instance = "mismatch";
    else if (
      typeof last !== "bigint" ||
      last < BigInt(retained) ||
      last > 10000n
    )
      report.issues.counter = "unexpected";
    else report.lastId = Number(last);
  }
  for (let start = 1; start <= report.lastId; start += 200) {
    const keys: Record<string, xdr.LedgerKey> = {};
    for (let id = start; id < start + 200 && id <= report.lastId; id++) {
      keys["link:" + id] = xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: contract.address().toScAddress(),
          key: nativeToScVal(BigInt(id), { type: "u64" }),
          durability: xdr.ContractDataDurability.persistent,
        }),
      );
    }
    await batch(keys);
  }
  return report;
}
