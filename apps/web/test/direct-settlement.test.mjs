import { describe, expect, test, vi } from "vitest";
import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  SorobanDataBuilder,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from "@stellar/stellar-sdk";
import {
  SettlementError,
  TESTNET_DIRECT_PIN,
  formatUsdc,
  parseUsdc,
  preparePay,
  preparePublish,
  readDirectLink,
  reconcileTransaction,
  submitTransaction,
  verifySignedCancelEnvelope,
  verifySignedPayEnvelope,
  verifySignedPublishEnvelope,
} from "../lib/direct-settlement";

const creator = Keypair.random().publicKey();
const collaborator = Keypair.random().publicKey();
const payer = Keypair.random().publicKey();

function contractInstanceEntry(
  contractId,
  wasmDigest = TESTNET_DIRECT_PIN.wasmDigest,
  asset = TESTNET_DIRECT_PIN.usdcSac,
) {
  const key = new Contract(contractId).getFootprint();
  const storage = [
    new xdr.ScMapEntry({
      key: nativeToScVal("Asset", { type: "symbol" }),
      val: new Address(asset).toScVal(),
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("LastId", { type: "symbol" }),
      val: nativeToScVal(2n, { type: "u64" }),
    }),
  ];
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Contract(contractId).address().toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvContractInstance(
        new xdr.ScContractInstance({
          executable: xdr.ContractExecutable.contractExecutableWasm(
            new xdr.Hash(Buffer.from(wasmDigest, "hex")),
          ),
          storage,
        }),
      ),
    }),
  );
  return { key, val, liveUntilLedgerSeq: 6462745 };
}

function sacInstanceEntry(contractId = TESTNET_DIRECT_PIN.usdcSac) {
  const key = new Contract(contractId).getFootprint();
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Contract(contractId).address().toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvContractInstance(
        new xdr.ScContractInstance({
          executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
          storage: [],
        }),
      ),
    }),
  );
  return { key, val, liveUntilLedgerSeq: 9281229 };
}

function linkEntry({
  id = 1n,
  state = [nativeToScVal("Open", { type: "symbol" })],
  base = 100_000_000n,
  early = [
    nativeToScVal("Early", { type: "symbol" }),
    nativeToScVal(90_000_000n, { type: "i128" }),
    nativeToScVal(2_000n, { type: "u64" }),
  ],
  expires = 5_000n,
  recipients = [
    [creator, 7000],
    [collaborator, 3000],
  ],
} = {}) {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Contract(TESTNET_DIRECT_PIN.contractId)
        .address()
        .toScAddress(),
      key: nativeToScVal(id, { type: "u64" }),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const linkVal = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: nativeToScVal("state", { type: "symbol" }),
      val: Array.isArray(state) ? xdr.ScVal.scvVec(state) : state,
    }),
    new xdr.ScMapEntry({
      key: nativeToScVal("terms", { type: "symbol" }),
      val: xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("asset", { type: "symbol" }),
          val: new Address(TESTNET_DIRECT_PIN.usdcSac).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("base", { type: "symbol" }),
          val: nativeToScVal(base, { type: "i128" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("creator", { type: "symbol" }),
          val: new Address(creator).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("early", { type: "symbol" }),
          val: xdr.ScVal.scvVec(early),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("expires", { type: "symbol" }),
          val: nativeToScVal(expires, { type: "u64" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("recipients", { type: "symbol" }),
          val: xdr.ScVal.scvVec(
            recipients.map(([addr, bps]) =>
              xdr.ScVal.scvVec([
                new Address(addr).toScVal(),
                nativeToScVal(bps, { type: "u32" }),
              ]),
            ),
          ),
        }),
      ]),
    }),
  ]);
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Contract(TESTNET_DIRECT_PIN.contractId)
        .address()
        .toScAddress(),
      key: nativeToScVal(id, { type: "u64" }),
      durability: xdr.ContractDataDurability.persistent,
      val: linkVal,
    }),
  );
  return { key, val, liveUntilLedgerSeq: 6462900 };
}

function makeServer({
  ledgerTime = 1_500n,
  wasmDigest = TESTNET_DIRECT_PIN.wasmDigest,
  asset = TESTNET_DIRECT_PIN.usdcSac,
  link = linkEntry(),
  simResult,
} = {}) {
  const entries = [
    contractInstanceEntry(TESTNET_DIRECT_PIN.contractId, wasmDigest, asset),
    sacInstanceEntry(),
    ...(link ? [link] : []),
  ];
  const byKey = new Map(entries.map((e) => [e.key.toXDR("base64"), e]));
  const simSuccess = () => {
    const txData = new xdr.SorobanTransactionData({
      ext: xdr.ExtensionPoint.v0(),
      resources: new xdr.SorobanResources({
        footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
        instructions: 100_000,
        diskReadBytes: 0,
        writeBytes: 0,
      }),
      resourceFee: xdr.Int64.fromString("150000"),
    });
    return {
      id: "sim-1",
      latestLedger: 6343850,
      events: [],
      transactionData: new SorobanDataBuilder(txData.toXDR("base64")),
      minResourceFee: "150000",
      _parsed: true,
      result: {
        auth: [],
        retval: nativeToScVal(3n, { type: "u64" }),
      },
    };
  };

  return {
    getNetwork: vi.fn(async () => ({ passphrase: Networks.TESTNET })),
    getLedgerEntries: vi.fn(async (...keys) => ({
      latestLedger: 6343850,
      entries: keys.map((k) => byKey.get(k.toXDR("base64"))).filter(Boolean),
    })),
    getLatestLedger: vi.fn(async () => ({ sequence: 6343850 })),
    getLedgers: vi.fn(async () => ({
      ledgers: [{ ledgerCloseTime: ledgerTime.toString() }],
    })),
    getAccount: vi.fn(async (pub) => new Account(pub, "1")),
    simulateTransaction: vi.fn(async () => simResult ?? simSuccess()),
    sendTransaction: vi.fn(),
    pollTransaction: vi.fn(),
  };
}

describe("USDC formatting and parsing", () => {
  test("preserves precision without rounding nonzero stroops to zero", () => {
    expect(formatUsdc(0n)).toBe("0.00");
    expect(formatUsdc(1n)).toBe("0.0000001");
    expect(formatUsdc(2_000_000n)).toBe("0.20");
    expect(formatUsdc(450_000_0000n)).toBe("450.00");
    expect(formatUsdc(90_071_992_547_409_931_234n)).toBe(
      "9007199254740.9931234",
    );
    expect(parseUsdc("450")).toBe(4_500_000_000n);
    expect(parseUsdc("0.0000001")).toBe(1n);
    expect(() => parseUsdc("0")).toThrow(SettlementError);
    expect(() => parseUsdc("1.12345678")).toThrow(SettlementError);
    expect(() => parseUsdc("-5")).toThrow(SettlementError);
  });
});

describe("readDirectLink", () => {
  test("computes early, base and expired windows and splits", async () => {
    const earlyView = await readDirectLink(
      makeServer({ ledgerTime: 1_999n }),
      1n,
    );
    expect(earlyView.deploymentVerified).toBe(true);
    expect(earlyView.window).toBe("early");
    expect(earlyView.currentPrice).toBe(90_000_000n);
    expect(earlyView.currentCredits).toEqual([
      { address: creator, amount: 63_000_000n },
      { address: collaborator, amount: 27_000_000n },
    ]);

    const baseView = await readDirectLink(
      makeServer({ ledgerTime: 2_000n }),
      1n,
    );
    expect(baseView.window).toBe("base");
    expect(baseView.currentPrice).toBe(100_000_000n);
    expect(baseView.currentCredits).toEqual([
      { address: creator, amount: 70_000_000n },
      { address: collaborator, amount: 30_000_000n },
    ]);

    const expiredView = await readDirectLink(
      makeServer({ ledgerTime: 5_000n }),
      1n,
    );
    expect(expiredView.window).toBe("expired");
    expect(expiredView.currentPrice).toBeUndefined();
  });

  test("decodes cancelled and paid receipts and preserves paid readability on pin mismatch", async () => {
    const cancelledView = await readDirectLink(
      makeServer({
        state: undefined,
        link: linkEntry({
          state: [nativeToScVal("Cancelled", { type: "symbol" })],
        }),
      }),
      1n,
    );
    expect(cancelledView.state).toEqual({ status: "cancelled" });
    expect(cancelledView.currentPrice).toBeUndefined();

    const paidReceipt = xdr.ScVal.scvVec([
      nativeToScVal("Paid", { type: "symbol" }),
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("at", { type: "symbol" }),
          val: nativeToScVal(1_800n, { type: "u64" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("credits", { type: "symbol" }),
          val: xdr.ScVal.scvVec([
            nativeToScVal(63_000_000n, { type: "i128" }),
            nativeToScVal(27_000_000n, { type: "i128" }),
          ]),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("payer", { type: "symbol" }),
          val: new Address(payer).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("price", { type: "symbol" }),
          val: nativeToScVal(90_000_000n, { type: "i128" }),
        }),
      ]),
    ]);
    const mismatchedPaid = await readDirectLink(
      makeServer({
        wasmDigest: "0".repeat(64),
        link: linkEntry({ state: paidReceipt }),
      }),
      1n,
    );
    expect(mismatchedPaid.deploymentVerified).toBe(false);
    expect(mismatchedPaid.state).toEqual({
      status: "paid",
      receipt: {
        payer,
        price: 90_000_000n,
        at: 1_800n,
        credits: [
          { address: creator, amount: 63_000_000n },
          { address: collaborator, amount: 27_000_000n },
        ],
      },
    });
  });
});

describe("preparePay and verifySignedPayEnvelope", () => {
  test("assembles valid pay tx, verifies envelope and separates zero Novo fee", async () => {
    const server = makeServer({ ledgerTime: 1_500n });
    const prepared = await preparePay(server, {
      linkId: 1n,
      payer,
      authorizedPrice: 90_000_000n,
    });
    expect(prepared.novoFeeStroops).toBe(0n);
    expect(prepared.networkFeeStroops).toBe(150_100n);
    expect(prepared.credits).toEqual([
      { address: creator, amount: 63_000_000n },
      { address: collaborator, amount: 27_000_000n },
    ]);

    const hash = verifySignedPayEnvelope(prepared.xdr, {
      linkId: 1n,
      payer,
      authorizedPrice: 90_000_000n,
    });
    expect(hash).toBe(prepared.txHash);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);

    // Tampered authorized price must fail verification.
    expect(() =>
      verifySignedPayEnvelope(prepared.xdr, {
        linkId: 1n,
        payer,
        authorizedPrice: 100_000_000n,
      }),
    ).toThrow(SettlementError);
    // Tampered contract must fail verification.
    const wrongTx = new TransactionBuilder(new Account(payer, "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        new Contract(TESTNET_DIRECT_PIN.usdcSac).call(
          "pay",
          nativeToScVal(1n, { type: "u64" }),
          new Address(payer).toScVal(),
          nativeToScVal(90_000_000n, { type: "i128" }),
        ),
      )
      .setTimeout(300)
      .build();
    expect(() =>
      verifySignedPayEnvelope(wrongTx.toXDR(), {
        linkId: 1n,
        payer,
        authorizedPrice: 90_000_000n,
      }),
    ).toThrow(SettlementError);

    // Publish and cancel envelope verification.
    const pubTx = new TransactionBuilder(new Account(creator, "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        new Contract(TESTNET_DIRECT_PIN.contractId).call(
          "publish",
          xdr.ScVal.scvMap([]),
        ),
      )
      .setTimeout(300)
      .build();
    expect(verifySignedPublishEnvelope(pubTx.toXDR(), creator)).toMatch(
      /^[0-9a-f]{64}$/,
    );
    expect(() => verifySignedPublishEnvelope(pubTx.toXDR(), payer)).toThrow(
      SettlementError,
    );
    expect(() => verifySignedPublishEnvelope(wrongTx.toXDR(), creator)).toThrow(
      SettlementError,
    );

    const cancelTx = new TransactionBuilder(new Account(creator, "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        new Contract(TESTNET_DIRECT_PIN.contractId).call(
          "cancel",
          nativeToScVal(2n, { type: "u64" }),
        ),
      )
      .setTimeout(300)
      .build();
    expect(
      verifySignedCancelEnvelope(cancelTx.toXDR(), { linkId: 2n, creator }),
    ).toMatch(/^[0-9a-f]{64}$/);
    expect(() =>
      verifySignedCancelEnvelope(cancelTx.toXDR(), { linkId: 3n, creator }),
    ).toThrow(SettlementError);
    expect(() =>
      verifySignedCancelEnvelope(cancelTx.toXDR(), {
        linkId: 2n,
        creator: payer,
      }),
    ).toThrow(SettlementError);
    expect(() =>
      verifySignedCancelEnvelope(pubTx.toXDR(), { linkId: 2n, creator }),
    ).toThrow(SettlementError);
  });

  test("blocks stale prices, self-payment, pin mismatch and simulated contract errors", async () => {
    await expect(
      preparePay(makeServer({ ledgerTime: 2_000n }), {
        linkId: 1n,
        payer,
        authorizedPrice: 90_000_000n,
      }),
    ).rejects.toMatchObject({
      code: "PRICE_CHANGED",
      currentPrice: 100_000_000n,
    });

    await expect(
      preparePay(makeServer({ ledgerTime: 1_500n }), {
        linkId: 1n,
        payer: creator,
        authorizedPrice: 90_000_000n,
      }),
    ).rejects.toMatchObject({ code: "SELF_PAYMENT" });

    await expect(
      preparePay(makeServer({ wasmDigest: "f".repeat(64) }), {
        linkId: 1n,
        payer,
        authorizedPrice: 90_000_000n,
      }),
    ).rejects.toMatchObject({ code: "DEPLOYMENT_MISMATCH" });

    await expect(
      preparePay(
        makeServer({
          ledgerTime: 1_500n,
          simResult: {
            id: "err",
            latestLedger: 6343850,
            error: "HostError: Error(Contract, #3)",
          },
        }),
        { linkId: 1n, payer, authorizedPrice: 90_000_000n },
      ),
    ).rejects.toMatchObject({ code: "CLOSED" });
  });
});

describe("preparePublish", () => {
  test("returns predicted link ID and enforces 16-recipient domain cap", async () => {
    const server = makeServer({ ledgerTime: 1_500n });
    const prepared = await preparePublish(server, {
      creator,
      base: 100_000_000n,
      early: { amount: 90_000_000n, cutoff: 2_000n },
      expiresAt: 5_000n,
      recipients: [
        { address: creator, bps: 7000 },
        { address: collaborator, bps: 3000 },
      ],
    });
    expect(prepared.predictedLinkId).toBe(3n);
    expect(prepared.novoFeeStroops).toBe(0n);

    const tooMany = Array.from({ length: 17 }, (_, i) => ({
      address: Keypair.random().publicKey(),
      bps: i === 0 ? 592 : 588,
    }));
    await expect(
      preparePublish(server, {
        creator,
        base: 100_000_000n,
        expiresAt: 5_000n,
        recipients: tooMany,
      }),
    ).rejects.toMatchObject({ code: "INVALID_TERMS" });
  });
});

describe("submitTransaction and reconcileTransaction", () => {
  test("distinguishes confirmed, pending and failed outcomes", async () => {
    const kp = Keypair.random();
    const tx = new TransactionBuilder(new Account(kp.publicKey(), "1"), {
      fee: "100",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        new Contract(TESTNET_DIRECT_PIN.contractId).call(
          "pay",
          nativeToScVal(1n, { type: "u64" }),
          new Address(kp.publicKey()).toScVal(),
          nativeToScVal(90_000_000n, { type: "i128" }),
        ),
      )
      .setTimeout(300)
      .build();
    tx.sign(kp);
    const signedXdr = tx.toXDR();

    const server = makeServer();
    server.sendTransaction.mockResolvedValueOnce({
      status: "PENDING",
      hash: "abc123",
    });
    server.pollTransaction.mockResolvedValueOnce({ status: "NOT_FOUND" });
    expect(await submitTransaction(server, signedXdr)).toEqual({
      status: "pending",
      txHash: "abc123",
    });

    server.pollTransaction.mockResolvedValueOnce({
      status: "SUCCESS",
      ledger: 6343900,
      returnValue: nativeToScVal(1n, { type: "u64" }),
    });
    expect(await reconcileTransaction(server, "abc123")).toEqual({
      status: "confirmed",
      txHash: "abc123",
      ledger: 6343900,
      returnValue: 1n,
    });

    server.sendTransaction.mockResolvedValueOnce({ status: "ERROR" });
    const failed = await submitTransaction(server, signedXdr);
    expect(failed.status).toBe("failed");
  });
});
