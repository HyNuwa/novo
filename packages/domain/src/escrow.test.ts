import { describe, expect, test } from "vitest";
import {
  REVIEW_WINDOW_SECONDS,
  TRUSTLESS_WORK_FEE_BPS,
  calculateProtectedRelease,
  calculateProtectedResolution,
  canEscalateDispute,
  computeReviewDeadline,
  evaluateMilestoneStatus,
  reconcileAgreementTotals,
  validateProtectedAgreement,
  validateRevisionRequest,
  validateSubmissionEvidence,
  type MilestoneCriterion,
  type ProtectedAgreementSpec,
} from "./escrow";

const criteriaDesign: MilestoneCriterion[] = [
  {
    id: "desktop",
    label: "Desktop preview",
    requiredEvidence: "PNG or Figma link",
  },
  {
    id: "mobile",
    label: "Mobile preview",
    requiredEvidence: "PNG or Figma link",
  },
  {
    id: "source",
    label: "Editable source",
    requiredEvidence: "Source archive ref",
  },
];

function sampleAgreement(): ProtectedAgreementSpec {
  return {
    merchantName: "Studio Norte",
    title: "Design & Build",
    asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    creator: "GCREATOR",
    client: "GCLIENT",
    resolver: "GRESOLVER",
    principal: 10_000_000_000n,
    feeBps: TRUSTLESS_WORK_FEE_BPS,
    milestones: [
      {
        title: "Design",
        amount: 4_000_000_000n,
        revisionAllowance: 2,
        criteria: criteriaDesign,
        recipients: [
          { address: "GCREATOR", bps: 7_000n },
          { address: "GCOLLAB", bps: 3_000n },
        ],
      },
      {
        title: "Delivery",
        amount: 6_000_000_000n,
        revisionAllowance: 1,
        criteria: [
          {
            id: "repo",
            label: "Code archive",
            requiredEvidence: "Commit hash",
          },
        ],
        recipients: [
          { address: "GCREATOR", bps: 6_000n },
          { address: "GCOLLAB", bps: 4_000n },
        ],
      },
    ],
  };
}

describe("protected escrow domain rules", () => {
  test("validates fixed 400/600 agreement and blocks invalid schedules or role overlap", () => {
    expect(() => validateProtectedAgreement(sampleAgreement())).not.toThrow();

    const base = sampleAgreement();
    expect(() =>
      validateProtectedAgreement({ ...base, principal: 9_500_000_000n }),
    ).toThrow(/equal agreement principal/);

    expect(() =>
      validateProtectedAgreement({ ...base, resolver: "GCLIENT" }),
    ).toThrow(/distinct/);

    const first = base.milestones[0]!;
    expect(() =>
      validateProtectedAgreement({
        ...base,
        milestones: [
          {
            ...first,
            recipients: [
              { address: "GCREATOR", bps: 7_000n },
              { address: "GRESOLVER", bps: 3_000n },
            ],
          },
          base.milestones[1]!,
        ],
      }),
    ).toThrow(/overlap/);

    expect(() =>
      validateProtectedAgreement({
        ...base,
        milestones: [first],
        principal: 4_000_000_000n,
      }),
    ).toThrow(/2 to 16/);
  });

  test("splits normal 400 release with 0.3% fee into 279.16 and 119.64", () => {
    const out = calculateProtectedRelease(4_000_000_000n, 30n, [
      { address: "GCREATOR", bps: 7_000n },
      { address: "GCOLLAB", bps: 3_000n },
    ]);
    expect(out.escrowFee).toBe(12_000_000n);
    expect(out.teamNet).toBe(3_988_000_000n);
    expect(out.credits).toEqual([
      { address: "GCREATOR", amount: 2_791_600_000n },
      { address: "GCOLLAB", amount: 1_196_400_000n },
    ]);
  });

  test("resolves 600 partial refund with 60/40 team split and 0.3% fee", () => {
    const out = calculateProtectedResolution(
      6_000_000_000n,
      1_500_000_000n,
      4_500_000_000n,
      30n,
      [
        { address: "GCREATOR", bps: 6_000n },
        { address: "GCOLLAB", bps: 4_000n },
      ],
    );
    expect(out.clientNet).toBe(1_495_500_000n);
    expect(out.totalFee).toBe(18_000_000n);
    expect(out.teamCredits).toEqual([
      { address: "GCREATOR", amount: 2_691_900_000n },
      { address: "GCOLLAB", amount: 1_794_600_000n },
    ]);
  });

  test("full refund skips team transfers and rejects tiny positive award leaving zero credit", () => {
    const refund = calculateProtectedResolution(
      6_000_000_000n,
      6_000_000_000n,
      0n,
      30n,
      [
        { address: "GCREATOR", bps: 6_000n },
        { address: "GCOLLAB", bps: 4_000n },
      ],
    );
    expect(refund.clientNet).toBe(5_982_000_000n);
    expect(refund.totalFee).toBe(18_000_000n);
    expect(refund.teamCredits).toEqual([]);

    expect(() =>
      calculateProtectedResolution(10n, 8n, 2n, 0n, [
        { address: "GCREATOR", bps: 6_000n },
        { address: "GCOLLAB", bps: 4_000n },
      ]),
    ).toThrow(/Nonpositive credit/);
  });

  test("enforces complete evidence, 168h deadline boundary and bounded revisions", () => {
    expect(
      validateSubmissionEvidence(criteriaDesign, [
        { criterionId: "desktop", reference: "file://desktop.png" },
        { criterionId: "mobile", reference: "file://mobile.png" },
      ]),
    ).toEqual({ ok: false, missingCriterionIds: ["source"] });

    expect(
      validateSubmissionEvidence(criteriaDesign, [
        { criterionId: "desktop", reference: "file://desktop.png" },
        { criterionId: "mobile", reference: "file://mobile.png" },
        { criterionId: "source", reference: "file://source.fig" },
      ]),
    ).toEqual({ ok: true });

    const submittedAt = 1_797_700_000n;
    const deadline = computeReviewDeadline(submittedAt);
    expect(deadline - submittedAt).toBe(REVIEW_WINDOW_SECONDS);
    expect(evaluateMilestoneStatus("review", deadline, deadline - 1n)).toBe(
      "review",
    );
    expect(evaluateMilestoneStatus("review", deadline, deadline)).toBe(
      "overdue",
    );

    const baseReq = {
      actorRole: "client" as const,
      status: "review" as const,
      reviewDeadlineSec: deadline,
      nowSec: deadline - 1n,
      currentVersion: 2,
      targetVersion: 2,
      revisionsUsed: 1,
      revisionAllowance: 2,
      criteria: criteriaDesign,
      unmetCriteria: ["desktop", "source"],
      reason: "Adjust spacing and export tokens",
    };
    expect(validateRevisionRequest(baseReq)).toEqual({ ok: true });
    expect(validateRevisionRequest({ ...baseReq, targetVersion: 1 }).ok).toBe(
      false,
    );
    expect(validateRevisionRequest({ ...baseReq, revisionsUsed: 2 }).ok).toBe(
      false,
    );
    expect(validateRevisionRequest({ ...baseReq, nowSec: deadline }).ok).toBe(
      false,
    );
    expect(
      validateRevisionRequest({ ...baseReq, actorRole: "creator" }).ok,
    ).toBe(false);
  });

  test("permits dispute by creator or client while unreleased, including overdue and approved", () => {
    for (const s of [
      "ready",
      "review",
      "changes",
      "overdue",
      "approved",
    ] as const) {
      expect(canEscalateDispute(s, "creator")).toBe(true);
      expect(canEscalateDispute(s, "client")).toBe(true);
      expect(canEscalateDispute(s, "collaborator")).toBe(false);
      expect(canEscalateDispute(s, "resolver")).toBe(false);
    }
    for (const s of ["pending", "released", "disputed", "resolved"] as const) {
      expect(canEscalateDispute(s, "creator")).toBe(false);
    }
  });

  test("reconciles partial, excess, terminal and unexplained balance states", () => {
    const partial = reconcileAgreementTotals({
      expectedPrincipal: 1000n,
      fundedAmount: 400n,
      milestones: [
        {
          status: "pending",
          amount: 400n,
          settledReleased: 0n,
          settledReturned: 0n,
          settledFee: 0n,
        },
        {
          status: "pending",
          amount: 600n,
          settledReleased: 0n,
          settledReturned: 0n,
          settledFee: 0n,
        },
      ],
    });
    expect(partial.held).toBe(400n);
    expect(partial.shortfall).toBe(600n);
    expect(partial.canClose).toBe(false);

    const excess = reconcileAgreementTotals({
      expectedPrincipal: 1000n,
      fundedAmount: 1050n,
      milestones: [
        {
          status: "released",
          amount: 400n,
          settledReleased: 398n,
          settledReturned: 0n,
          settledFee: 2n,
        },
        {
          status: "resolved",
          amount: 600n,
          settledReleased: 448n,
          settledReturned: 150n,
          settledFee: 2n,
        },
      ],
    });
    expect(excess.excess).toBe(50n);
    expect(excess.needsReconciliation).toBe(true);
    expect(excess.canClose).toBe(false);

    const clean = reconcileAgreementTotals({
      expectedPrincipal: 1000n,
      fundedAmount: 1000n,
      milestones: [
        {
          status: "released",
          amount: 400n,
          settledReleased: 398n,
          settledReturned: 0n,
          settledFee: 2n,
        },
        {
          status: "resolved",
          amount: 600n,
          settledReleased: 448n,
          settledReturned: 150n,
          settledFee: 2n,
        },
      ],
    });
    expect(clean.held).toBe(0n);
    expect(clean.needsReconciliation).toBe(false);
    expect(clean.canClose).toBe(true);
  });
});
