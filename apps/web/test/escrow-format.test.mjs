import { describe, expect, test } from "vitest";
import {
  calculateProtectedRelease,
  calculateProtectedResolution,
} from "@novo/domain";
import {
  formatBps,
  formatStroops,
  isSafeHttpsUrl,
  parseNonNegUsdcSafe,
  parsePercentBps,
  parseUsdcSafe,
  previewReleaseBreakdown,
  previewResolutionBreakdown,
} from "../lib/escrow-format";

const RECIPIENTS = [
  {
    address: "GABJ24355427E3W3J5Y56K6K4X3B3X5Q4J2F2Y5N6R7T2V3X5Z7A2B3C",
    bps: 7000,
  },
  {
    address: "GCLJ24355427E3W3J5Y56K6K4X3B3X5Q4J2F2Y5N6R7T2V3X5Z7A2B3D",
    bps: 3000,
  },
];

const DOMAIN_RECIPIENTS = RECIPIENTS.map((r) => ({
  address: r.address,
  bps: BigInt(r.bps),
}));

describe("escrow-format release and resolution previews", () => {
  test("matches @novo/domain release breakdown for standard and odd stroops", () => {
    for (const gross of [10_000_000n, 40_000_000n, 1_000_003n, 33_333_337n]) {
      const ui = previewReleaseBreakdown(gross, 30n, RECIPIENTS);
      const dom = calculateProtectedRelease(gross, 30n, DOMAIN_RECIPIENTS);
      expect(ui).not.toBeNull();
      expect(ui?.gross).toBe(dom.gross);
      expect(ui?.escrowFee).toBe(dom.escrowFee);
      expect(ui?.teamNet).toBe(dom.teamNet);
      expect(ui?.credits).toEqual(dom.credits);
    }
  });

  test("matches @novo/domain resolution breakdown for 60/40 split and 100% refund", () => {
    const partialUi = previewResolutionBreakdown(
      40_000_001n,
      24_000_001n,
      16_000_000n,
      30n,
      RECIPIENTS,
    );
    const partialDom = calculateProtectedResolution(
      40_000_001n,
      24_000_001n,
      16_000_000n,
      30n,
      DOMAIN_RECIPIENTS,
    );
    expect(partialUi).toEqual(partialDom);

    const fullRefundUi = previewResolutionBreakdown(
      20_000_000n,
      20_000_000n,
      0n,
      30n,
      RECIPIENTS,
    );
    const fullRefundDom = calculateProtectedResolution(
      20_000_000n,
      20_000_000n,
      0n,
      30n,
      DOMAIN_RECIPIENTS,
    );
    expect(fullRefundUi).toEqual(fullRefundDom);
    expect(fullRefundUi?.teamCredits).toEqual([]);
  });

  test("rejects mismatched totals or invalid splits", () => {
    expect(
      previewResolutionBreakdown(
        10_000_000n,
        4_000_000n,
        5_000_000n,
        30n,
        RECIPIENTS,
      ),
    ).toBeNull();
    expect(
      previewReleaseBreakdown(10_000_000n, 30n, [
        { address: RECIPIENTS[0].address, bps: 5000 },
      ]),
    ).toBeNull();
  });

  test("formats and parses USDC amounts and BPS safely", () => {
    expect(parseUsdcSafe("12.3456789")).toBe(123_456_789n);
    expect(parseUsdcSafe("0")).toBeNull();
    expect(parseNonNegUsdcSafe("0")).toBe(0n);
    expect(parseUsdcSafe("1.12345678")).toBeNull();
    expect(parsePercentBps("33.33")).toBe(3333);
    expect(parsePercentBps("0")).toBeNull();
    expect(formatStroops(123_456_789n)).toBe("12.3456789");
    expect(formatStroops(0n)).toBe("0.00");
    expect(formatBps(7000)).toBe("70%");
    expect(formatBps(3330)).toBe("33.3%");
    expect(formatBps(3333)).toBe("33.33%");
  });

  test("allows only https URLs for clickable evidence links", () => {
    expect(isSafeHttpsUrl("https://example.com/delivery")).toBe(true);
    expect(isSafeHttpsUrl("http://example.com/delivery")).toBe(false);
    expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsUrl("data:text/html,<script>alert(1)</script>")).toBe(
      false,
    );
    expect(isSafeHttpsUrl("sha256:abcdef123456")).toBe(false);
  });
});
