import { Networks } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  MAINNET_USDC_SAC,
  getExplorerContractUrl,
  getExplorerTxUrl,
  getNetworkDisplayName,
  parseNetworkMode,
} from "../lib/network-config";
import {
  TESTNET_DIRECT_PIN,
  getActiveDirectPin,
} from "../lib/direct-settlement";
import {
  TESTNET_ESCROW_PINS,
  getActiveEscrowPins,
} from "../lib/protected-escrow";

const VALID_MAINNET_CONTRACT =
  "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const VALID_RPC_URL = "https://example.stellar-mainnet.quiknode.pro/token/";

describe("network-config", () => {
  it("defaults to testnet and builds matching explorer URLs", () => {
    expect(parseNetworkMode(undefined)).toBe("testnet");
    expect(parseNetworkMode("testnet")).toBe("testnet");
    expect(parseNetworkMode("MAINNET")).toBe("mainnet");
    expect(parseNetworkMode("public")).toBe("mainnet");
    expect(() => parseNetworkMode("futurenet")).toThrow(
      "Invalid Stellar network",
    );

    expect(getNetworkDisplayName("testnet")).toBe("Stellar Testnet");
    expect(getNetworkDisplayName("mainnet")).toBe("Stellar Mainnet");
    expect(getExplorerTxUrl("abc123", "testnet")).toBe(
      "https://stellar.expert/explorer/testnet/tx/abc123",
    );
    expect(getExplorerTxUrl("abc123", "mainnet")).toBe(
      "https://stellar.expert/explorer/public/tx/abc123",
    );
    expect(getExplorerContractUrl(VALID_MAINNET_CONTRACT, "mainnet")).toBe(
      `https://stellar.expert/explorer/public/contract/${VALID_MAINNET_CONTRACT}`,
    );
  });
});

describe("getActiveDirectPin", () => {
  it("preserves Testnet defaults when unset", () => {
    expect(getActiveDirectPin({})).toEqual(TESTNET_DIRECT_PIN);
  });

  it("requires STELLAR_RPC_URL and NOVO_DIRECT_CONTRACT_ID on mainnet", () => {
    expect(() =>
      getActiveDirectPin({ NOVO_STELLAR_NETWORK: "mainnet" }),
    ).toThrow("STELLAR_RPC_URL");
    expect(() =>
      getActiveDirectPin({
        NOVO_STELLAR_NETWORK: "mainnet",
        STELLAR_RPC_URL: VALID_RPC_URL,
      }),
    ).toThrow("NOVO_DIRECT_CONTRACT_ID");
    expect(() =>
      getActiveDirectPin({
        NOVO_STELLAR_NETWORK: "mainnet",
        STELLAR_RPC_URL: "http://insecure.example.com/",
        NOVO_DIRECT_CONTRACT_ID: VALID_MAINNET_CONTRACT,
      }),
    ).toThrow("HTTPS");

    const pin = getActiveDirectPin({
      NOVO_STELLAR_NETWORK: "mainnet",
      STELLAR_RPC_URL: VALID_RPC_URL,
      NOVO_DIRECT_CONTRACT_ID: VALID_MAINNET_CONTRACT,
    });
    expect(pin.network).toBe(Networks.PUBLIC);
    expect(pin.rpcUrl).toBe(VALID_RPC_URL);
    expect(pin.contractId).toBe(VALID_MAINNET_CONTRACT);
    expect(pin.usdcSac).toBe(MAINNET_USDC_SAC);
    expect(pin.wasmDigest).toBe(TESTNET_DIRECT_PIN.wasmDigest);
  });
});

describe("getActiveEscrowPins", () => {
  it("preserves Testnet defaults and requires HTTPS STELLAR_RPC_URL on mainnet", () => {
    expect(getActiveEscrowPins({})).toEqual(TESTNET_ESCROW_PINS);
    expect(() =>
      getActiveEscrowPins({ NOVO_STELLAR_NETWORK: "mainnet" }),
    ).toThrow("STELLAR_RPC_URL");

    const pins = getActiveEscrowPins({
      NOVO_STELLAR_NETWORK: "mainnet",
      STELLAR_RPC_URL: VALID_RPC_URL,
    });
    expect(pins.network).toBe(Networks.PUBLIC);
    expect(pins.rpcUrl).toBe(VALID_RPC_URL);
    expect(pins.usdcSac).toBe(MAINNET_USDC_SAC);
  });
});
