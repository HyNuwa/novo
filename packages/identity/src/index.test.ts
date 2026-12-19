import { Networks } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import { assertNetwork } from "./index";

test("only the full Testnet passphrase is accepted", () => {
  expect(() => assertNetwork(Networks.TESTNET)).not.toThrow();
  for (const network of [Networks.PUBLIC, "", "testnet"]) {
    expect(() => assertNetwork(network)).toThrow("Testnet required");
  }
});
