import { expect, test } from "vitest";
import { calculatePrice, calculateSplit, LocalPaymentLink } from "./index";

const schedule = {
  base: 500n,
  early: { amount: 450n, cutoff: 100n },
  expiresAt: 200n,
};

test("only direct link creation caps the split at 16 destinations", () => {
  const recipients = Array.from({ length: 16 }, (_, i) => ({
    address: String(i),
    bps: 625n,
  }));
  const link = new LocalPaymentLink(schedule, recipients);
  const addresses = recipients.map(({ address }) => address);
  expect(link.settlePayment(99n, 450n, new Set(addresses))).toEqual(
    addresses.map((address, i) => ({ address, amount: i === 0 ? 30n : 28n })),
  );

  const larger = [
    ...recipients.slice(0, 15),
    { address: "15", bps: 325n },
    { address: "16", bps: 300n },
  ];
  expect(calculateSplit(450n, larger)).toHaveLength(17);
  expect(() => new LocalPaymentLink(schedule, larger)).toThrow("Invalid split");
});

test("the early price ends at the exact cutoff", () => {
  expect(calculatePrice(schedule, 99n)).toBe(450n);
  expect(calculatePrice(schedule, 100n)).toBe(500n);
  expect(calculatePrice({ base: 500n, expiresAt: 200n }, 99n)).toBe(500n);
});

test("the quote cannot be priced at or after expiry", () => {
  for (const time of [200n, 201n]) {
    expect(() => calculatePrice(schedule, time)).toThrow("Expired");
    const link = new LocalPaymentLink(schedule, team);
    expect(() => link.settlePayment(time, 500n, eligible)).toThrow("Expired");
    expect(link.state).toEqual({ status: "open" });
  }
});

test.each([
  { ...schedule, base: 0n },
  { ...schedule, early: { amount: 0n, cutoff: 100n } },
  { ...schedule, early: { amount: 500n, cutoff: 100n } },
  { ...schedule, early: { amount: 450n, cutoff: 200n } },
])("invalid price schedule is rejected", (invalid) => {
  expect(() => calculatePrice(invalid, 99n)).toThrow("Invalid schedule");
});

const team = [
  { address: "studio", bps: 7000n },
  { address: "designer", bps: 3000n },
];

test("70/30 pays the published recipients in order, including the remainder", () => {
  expect(calculateSplit(101n, team)).toEqual([
    { address: "studio", amount: 71n },
    { address: "designer", amount: 30n },
  ]);
  expect(
    calculateSplit(9007199254740993n, [{ address: "solo", bps: 10000n }]),
  ).toEqual([{ address: "solo", amount: 9007199254740993n }]);
});

test.each([
  { recipients: [] },
  { recipients: [{ address: "a", bps: 9999n }] },
  { recipients: [{ address: "", bps: 10000n }] },
  {
    recipients: [
      { address: "a", bps: 7000n },
      { address: "a", bps: 3000n },
    ],
  },
  {
    recipients: [
      { address: "a", bps: 10001n },
      { address: "b", bps: -1n },
    ],
  },
])("invalid split $recipients is rejected", ({ recipients }) => {
  expect(() => calculateSplit(500n, recipients)).toThrow("Invalid split");
});

test("no recipient can be left with zero units after rounding", () => {
  expect(() => calculateSplit(3n, team)).toThrow("Nonpositive credit");
});

const eligible = new Set(["studio", "designer"]);
test.each([
  [99n, 450n, 315n, 135n],
  [100n, 500n, 350n, 150n],
])(
  "settlement at %s commits the full payment",
  (ledgerTime, price, studio, designer) => {
    const link = new LocalPaymentLink(schedule, team);
    const credits = link.settlePayment(ledgerTime, price, eligible);
    expect(credits).toEqual([
      { address: "studio", amount: studio },
      { address: "designer", amount: designer },
    ]);
    expect(link.state).toEqual({ status: "paid", credits });
  },
);

test("a stale authorization cannot pay the new price", () => {
  const link = new LocalPaymentLink(schedule, team);
  expect(() => link.settlePayment(100n, 450n, eligible)).toThrow(
    "Price changed",
  );
  expect(link.state).toEqual({ status: "open" });
});

test("an ineligible second recipient leaves no first credit and allows a retry", () => {
  const link = new LocalPaymentLink(schedule, team);
  expect(() => link.settlePayment(99n, 450n, new Set(["studio"]))).toThrow(
    "Ineligible recipient",
  );
  expect(link.state).toEqual({ status: "open" });
  expect(link.settlePayment(99n, 450n, eligible)).toEqual([
    { address: "studio", amount: 315n },
    { address: "designer", amount: 135n },
  ]);
});

test("a second attempt cannot replace the original payment", () => {
  const link = new LocalPaymentLink(schedule, team);
  link.settlePayment(99n, 450n, eligible);
  const original = link.state;
  expect(() => link.settlePayment(100n, 500n, eligible)).toThrow("Link closed");
  expect(link.state).toBe(original);
});

test("cancellation and payment are mutually exclusive", () => {
  const cancelled = new LocalPaymentLink(schedule, team);
  cancelled.cancel();
  expect(() => cancelled.settlePayment(99n, 450n, eligible)).toThrow(
    "Link closed",
  );
  expect(cancelled.state).toEqual({ status: "cancelled" });

  const paid = new LocalPaymentLink(schedule, team);
  paid.settlePayment(99n, 450n, eligible);
  const original = paid.state;
  expect(() => paid.cancel()).toThrow("Link closed");
  expect(paid.state).toBe(original);
});

test("editing the original schedule and team never changes a published link", () => {
  const draft = structuredClone(schedule);
  const members = structuredClone(team);
  const link = new LocalPaymentLink(draft, members);
  draft.early.amount = 1n;
  members.reverse();
  members[0]!.address = "other";
  expect(link.settlePayment(99n, 450n, eligible)).toEqual([
    { address: "studio", amount: 315n },
    { address: "designer", amount: 135n },
  ]);
});

test("a split must pay everyone even at the lowest offered price", () => {
  const invalid = { ...schedule, early: { amount: 3n, cutoff: 100n } };
  expect(() => new LocalPaymentLink(invalid, team)).toThrow(
    "Nonpositive credit",
  );
});

test("a link cannot be created with an invalid price schedule", () => {
  expect(() => new LocalPaymentLink({ ...schedule, base: 450n }, team)).toThrow(
    "Invalid schedule",
  );
});
