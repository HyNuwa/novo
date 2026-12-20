import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { LocalPaymentLink } from "./index";

const cases = readFileSync(
  new URL("../../../fixtures/direct.tsv", import.meta.url),
  "utf8",
)
  .trim()
  .split(/\r?\n/)
  .slice(1);
for (const row of cases) {
  const [name, base, early, time, amount, first, second] = row.split("\t");
  test("contract parity: " + name, () => {
    const link = new LocalPaymentLink(
      {
        base: BigInt(base),
        expiresAt: 200n,
        ...(early === "0"
          ? {}
          : { early: { amount: BigInt(early), cutoff: 100n } }),
      },
      [
        { address: "a", bps: 7000n },
        { address: "b", bps: 3000n },
      ],
    );
    const settle = () =>
      link.settlePayment(BigInt(time), BigInt(amount), new Set(["a", "b"]));
    if (second === "-") {
      expect(settle).toThrow(first === "Expired" ? "Expired" : "Price changed");
      expect(link.state.status).toBe("open");
    } else
      expect(settle().map((c) => String(c.amount))).toEqual([first, second]);
  });
}
