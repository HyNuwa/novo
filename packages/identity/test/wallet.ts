import { Keypair, Networks, Transaction } from "@stellar/stellar-sdk";

export function wallet() {
  const key = Keypair.random();
  return {
    key,
    account: key.publicKey(),
    network: Networks.TESTNET,
    sign(xdr: string, network: string = Networks.TESTNET) {
      const tx = new Transaction(xdr, network);
      tx.sign(key);
      return tx.toXDR();
    },
  };
}
