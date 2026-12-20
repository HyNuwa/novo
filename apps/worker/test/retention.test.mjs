import { expect, test } from "vitest";
import { Networks, nativeToScVal as sc, Address } from "@stellar/stellar-sdk";
import { inspectRetention } from "../src/retention.ts";

function network(count = 1) {
  const storage = [
    [
      "Asset",
      new Address(
        "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      ).toScVal(),
    ],
    ["LastId", sc(BigInt(count), { type: "u64" })],
  ].map(([key, val]) => ({ key: sc([key]), val }));
  const instance = {
    storage,
    executable: {
      type: "contractExecutableWasm",
      wasmHash: {
        value: Buffer.from(
          "eb3e79d43e816ed9332e65e084d5d364f79e0930d26c860387700580d36abc96",
          "hex",
        ),
      },
    },
  };
  const settings = {
    type: "configSetting",
    configSetting: {
      type: "configSettingStateArchival",
      stateArchivalSettings: { minPersistentTtl: 100 },
    },
  };
  return {
    getNetwork: async () => ({ passphrase: Networks.TESTNET }),
    getLedgerEntries: async (...keys) => {
      expect(keys.length).toBeLessThanOrEqual(200);
      return {
        latestLedger: 1000,
        entries: keys
          .map((key, i) => ({
            key,
            liveUntilLedgerSeq: 1050,
            val:
              key.type === "configSetting"
                ? settings
                : {
                    type: "contractData",
                    contractData: {
                      val: {
                        type: "scvContractInstance",
                        instance:
                          i === 1
                            ? instance
                            : {
                                executable: {
                                  type: "contractExecutableStellarAsset",
                                },
                              },
                      },
                    },
                  },
          }))
          .reverse(),
      };
    },
  };
}

test("checks each persistent link, including receipts, in bounded batches", async () => {
  const report = await inspectRetention(network(201));
  expect(report.lastId).toBe(201);
  expect(report.issues).toEqual({});
  expect(report.remaining["link:201"]).toBe(50);
  expect(Object.keys(report.remaining)).toHaveLength(204);
});

test("alerts below half the live minimum and on missing records", async () => {
  const server = network(),
    read = server.getLedgerEntries;
  server.getLedgerEntries = async (...keys) => {
    const result = await read(...keys);
    if (keys.length === 1) result.entries = [];
    else
      result.entries.find(
        (e) => e.key.type === "contractCode",
      ).liveUntilLedgerSeq = 1049;
    return result;
  };
  expect((await inspectRetention(server)).issues).toEqual({
    code: "low",
    "link:1": "missing",
  });
});

test("rejects a different network", async () => {
  await expect(
    inspectRetention({
      ...network(),
      getNetwork: async () => ({ passphrase: "other" }),
    }),
  ).rejects.toThrow();
});
