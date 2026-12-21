import { describe, expect, test } from "vitest";
import { testStore } from "./fixture.mjs";

const NETWORK = "Test SDF Network ; September 2015";
const ASSET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const CREATOR = "GCREATOR000000000000000000000000000000000000000000000001";
const CLIENT = "GCLIENT0000000000000000000000000000000000000000000000002";
const RESOLVER = "GRESOLVER00000000000000000000000000000000000000000000003";
const COLLAB = "GCOLLAB0000000000000000000000000000000000000000000000004";
const STRANGER = "GSTRANGER00000000000000000000000000000000000000000000005";
const ADMIN = "GADMIN00000000000000000000000000000000000000000000000006";
const FEE = "GFEE0000000000000000000000000000000000000000000000000007";

function draftInput(creatorOwnerId) {
  return {
    network: NETWORK,
    creatorOwnerId,
    creatorAddress: CREATOR,
    clientAddress: CLIENT,
    resolverAddress: RESOLVER,
    asset: ASSET,
    merchantName: "Studio Norte",
    title: "Design & Build",
    principal: "10000000000",
    feeBps: 30,
    recipientLabels: {
      [CREATOR]: "Lead Designer",
      [COLLAB]: "Partner Dev",
    },
    milestones: [
      {
        title: "Design",
        amount: "4000000000",
        revisionAllowance: 1,
        criteria: [
          { id: "desktop", label: "Desktop", requiredEvidence: "PNG link" },
          { id: "source", label: "Source", requiredEvidence: "Figma file" },
        ],
        recipients: [
          { address: CREATOR, bps: 7000 },
          { address: COLLAB, bps: 3000 },
        ],
      },
      {
        title: "Delivery",
        amount: "6000000000",
        revisionAllowance: 1,
        criteria: [
          { id: "repo", label: "Repo", requiredEvidence: "Commit hash" },
        ],
        recipients: [{ address: CREATOR, bps: 10000 }],
      },
    ],
  };
}

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "protected escrow PostgreSQL store",
  () => {
    const { escrow, pg } = testStore();

    async function ensureAccount(address) {
      const [row] = await pg`
        INSERT INTO workspace_accounts (network, address)
        VALUES (${NETWORK}, ${address})
        ON CONFLICT (network, address) DO UPDATE SET address = EXCLUDED.address
        RETURNING id
      `;
      return row.id;
    }

    test("enforces E1–E6 lifecycle, privacy matrix, bounded revisions and evidence purge", async () => {
      const creatorOwnerId = await ensureAccount(CREATOR);
      const strangerOwnerId = await ensureAccount(STRANGER);
      const clientOwnerId = await ensureAccount(CLIENT);
      const collabOwnerId = await ensureAccount(COLLAB);
      const resolverOwnerId = await ensureAccount(RESOLVER);

      const { id, termsHash } = await escrow.createDraft(
        draftInput(creatorOwnerId),
      );

      // Stranger and resolver before dispute cannot view the agreement.
      expect(
        await escrow.getAgreementForViewer({
          agreementId: id,
          viewerAddress: STRANGER,
          viewerOwnerId: strangerOwnerId,
          nowSec: 1000n,
        }),
      ).toBeUndefined();
      expect(
        await escrow.getAgreementForViewer({
          agreementId: id,
          viewerAddress: RESOLVER,
          viewerOwnerId: resolverOwnerId,
          nowSec: 1000n,
        }),
      ).toBeUndefined();

      // Client sees full terms WITHOUT private labels.
      const clientDraft = await escrow.getAgreementForViewer({
        agreementId: id,
        viewerAddress: CLIENT,
        viewerOwnerId: clientOwnerId,
        nowSec: 1000n,
      });
      expect(clientDraft.role).toBe("client");
      expect(clientDraft.recipientLabels).toBeUndefined();

      // Wrong hash blocks acceptance.
      await expect(
        escrow.acceptTerms({
          agreementId: id,
          clientAddress: CLIENT,
          termsHash: "0".repeat(64),
        }),
      ).rejects.toThrow(/changed/);
      await escrow.acceptTerms({
        agreementId: id,
        clientAddress: CLIENT,
        termsHash,
      });

      await escrow.bindContracts({
        agreementId: id,
        creatorOwnerId,
        escrowContractId: "CESCROW1",
        releaseRouteId: "CRELEASE1",
        resolutionRouteId: "CRESOLVE1",
        adminAddress: ADMIN,
        feeAddress: FEE,
      });

      // Partial funding stays awaiting_funding; full funding moves to active/ready.
      const partial = await escrow.recordFunding({
        agreementId: id,
        newFundedAmount: "4000000000",
      });
      expect(partial).toEqual({
        status: "awaiting_funding",
        fundedAmount: "4000000000",
      });
      expect(await escrow.getHeldInEscrowTotal(NETWORK, CREATOR)).toBe(
        "4000000000",
      );

      const full = await escrow.recordFunding({
        agreementId: id,
        newFundedAmount: "10000000000",
      });
      expect(full).toEqual({ status: "active", fundedAmount: "10000000000" });

      // Incomplete submission rejected.
      await expect(
        escrow.submitDelivery({
          agreementId: id,
          milestoneIndex: 0,
          creatorAddress: CREATOR,
          evidence: [
            { criterionId: "desktop", reference: "file://desktop.png" },
          ],
          submittedAtSec: 1000n,
        }),
      ).rejects.toThrow(/source/);

      const sub1 = await escrow.submitDelivery({
        agreementId: id,
        milestoneIndex: 0,
        creatorAddress: CREATOR,
        evidence: [
          { criterionId: "desktop", reference: "file://desktop.png" },
          { criterionId: "source", reference: "file://source.fig" },
        ],
        submittedAtSec: 1000n,
      });
      expect(sub1).toEqual({ version: 1, reviewDeadline: 605800n });

      // Overdue blocks revision request while preserving review/approval.
      await expect(
        escrow.requestRevision({
          agreementId: id,
          milestoneIndex: 0,
          clientAddress: CLIENT,
          targetVersion: 1,
          unmetCriteria: ["desktop"],
          reason: "Too late",
          nowSec: 605800n,
        }),
      ).rejects.toThrow(/deadline/);

      // Valid revision consumes the sole round.
      const rev = await escrow.requestRevision({
        agreementId: id,
        milestoneIndex: 0,
        clientAddress: CLIENT,
        targetVersion: 1,
        unmetCriteria: ["desktop"],
        reason: "Fix spacing",
        nowSec: 2000n,
      });
      expect(rev).toEqual({ revisionsUsed: 1, remainingRounds: 0 });

      const sub2 = await escrow.submitDelivery({
        agreementId: id,
        milestoneIndex: 0,
        creatorAddress: CREATOR,
        evidence: [
          { criterionId: "desktop", reference: "file://desktop-v2.png" },
          { criterionId: "source", reference: "file://source-v2.fig" },
        ],
        submittedAtSec: 3000n,
      });
      expect(sub2.version).toBe(2);

      // Stale and exhausted rounds fail.
      await expect(
        escrow.requestRevision({
          agreementId: id,
          milestoneIndex: 0,
          clientAddress: CLIENT,
          targetVersion: 1,
          unmetCriteria: ["desktop"],
          reason: "Stale",
          nowSec: 3500n,
        }),
      ).rejects.toThrow(/stale/);
      await expect(
        escrow.requestRevision({
          agreementId: id,
          milestoneIndex: 0,
          clientAddress: CLIENT,
          targetVersion: 2,
          unmetCriteria: ["desktop"],
          reason: "Out of rounds",
          nowSec: 3500n,
        }),
      ).rejects.toThrow(/No included revision rounds/);

      await escrow.recordApproval({
        agreementId: id,
        milestoneIndex: 0,
        clientAddress: CLIENT,
      });
      await escrow.recordRelease({
        agreementId: id,
        milestoneIndex: 0,
        releasedAmount: "3988000000",
        escrowFee: "12000000",
        credits: [
          { address: CREATOR, amount: "2791600000" },
          { address: COLLAB, amount: "1196400000" },
        ],
        txHash: "a".repeat(64),
        ledger: 100n,
      });

      // Collaborator sees ONLY milestone 0 and own credit, NO labels or evidence.
      const collabView = await escrow.getAgreementForViewer({
        agreementId: id,
        viewerAddress: COLLAB,
        viewerOwnerId: collabOwnerId,
        nowSec: 4000n,
      });
      expect(collabView.role).toBe("collaborator");
      expect(collabView.recipientLabels).toBeUndefined();
      expect(collabView.milestones).toHaveLength(1);
      expect(collabView.milestones[0].ownBps).toBe(3000);
      expect(collabView.milestones[0].ownCredit).toBe("1196400000");
      expect(collabView.milestones[0].recipients).toBeUndefined();
      expect(collabView.milestones[0].submissions).toBeUndefined();

      // Creator opens dispute on milestone 1 without client signature; resolver sees ONLY milestone 1.
      await escrow.submitDelivery({
        agreementId: id,
        milestoneIndex: 1,
        creatorAddress: CREATOR,
        evidence: [{ criterionId: "repo", reference: "commit:abc123" }],
        submittedAtSec: 4000n,
      });
      await escrow.recordDispute({
        agreementId: id,
        milestoneIndex: 1,
        actorAddress: CREATOR,
        reason: "Client unresponsive",
      });

      const resolverView = await escrow.getAgreementForViewer({
        agreementId: id,
        viewerAddress: RESOLVER,
        viewerOwnerId: resolverOwnerId,
        nowSec: 5000n,
      });
      expect(resolverView.role).toBe("resolver");
      expect(resolverView.recipientLabels).toBeUndefined();
      expect(resolverView.milestones).toHaveLength(1);
      expect(resolverView.milestones[0].index).toBe(1);
      expect(resolverView.milestones[0].submissions).toHaveLength(1);

      // Evidence purge refuses while disputed.
      await expect(
        escrow.purgeResolvedEvidence({
          agreementId: id,
          milestoneIndex: 1,
          actorAddress: RESOLVER,
        }),
      ).rejects.toThrow(/active or disputed/);

      const closed = await escrow.recordResolution({
        agreementId: id,
        milestoneIndex: 1,
        resolverAddress: RESOLVER,
        teamReleasedAmount: "4486500000",
        clientReturnedAmount: "1495500000",
        escrowFee: "18000000",
        credits: [{ address: CREATOR, amount: "4486500000" }],
        txHash: "b".repeat(64),
        ledger: 101n,
      });
      expect(closed.agreementStatus).toBe("closed");
      expect(await escrow.getHeldInEscrowTotal(NETWORK, CREATOR)).toBe("0");

      // Post-closure purge deletes submissions and feedback cleanly.
      const purged = await escrow.purgeResolvedEvidence({
        agreementId: id,
        milestoneIndex: 1,
        actorAddress: RESOLVER,
      });
      expect(purged).toEqual({ deletedSubmissions: 1, deletedFeedback: 0 });
      const postPurge = await escrow.getAgreementForViewer({
        agreementId: id,
        viewerAddress: RESOLVER,
        viewerOwnerId: resolverOwnerId,
        nowSec: 6000n,
      });
      expect(postPurge.milestones[0].submissions).toEqual([]);
      expect(postPurge.milestones[0].evidencePurged).toBe(true);
    });

    test("flags excess funding as needs_reconciliation and tracks pending attempts", async () => {
      const creatorOwnerId = await ensureAccount(CREATOR);
      const { id, termsHash } = await escrow.createDraft(
        draftInput(creatorOwnerId),
      );
      await escrow.acceptTerms({
        agreementId: id,
        clientAddress: CLIENT,
        termsHash,
      });
      await escrow.bindContracts({
        agreementId: id,
        creatorOwnerId,
        escrowContractId: "CESCROW2",
        releaseRouteId: "CRELEASE2",
        resolutionRouteId: "CRESOLVE2",
        adminAddress: ADMIN,
        feeAddress: FEE,
      });
      const excess = await escrow.recordFunding({
        agreementId: id,
        newFundedAmount: "10200000000",
      });
      expect(excess.status).toBe("needs_reconciliation");

      await escrow.recordAttempt({
        network: NETWORK,
        agreementId: id,
        milestoneIndex: 0,
        action: "fund",
        txHash: "c".repeat(64),
        actorAddress: CLIENT,
      });
      expect(await escrow.listPendingAttempts(NETWORK, id)).toHaveLength(1);
      await escrow.resolveAttempt({
        network: NETWORK,
        txHash: "c".repeat(64),
        status: "confirmed",
        ledger: 200n,
      });
      expect(await escrow.listPendingAttempts(NETWORK, id)).toHaveLength(0);
    });

    test("locks milestone final deliverable from client until release", async () => {
      const creatorOwnerId = await ensureAccount(CREATOR);
      const clientOwnerId = await ensureAccount(CLIENT);

      const { id, termsHash } = await escrow.createDraft(
        draftInput(creatorOwnerId),
      );
      await escrow.acceptTerms({
        agreementId: id,
        clientAddress: CLIENT,
        termsHash,
      });
      await escrow.bindContracts({
        agreementId: id,
        creatorOwnerId,
        escrowContractId: "CESCROW_VAULT",
        releaseRouteId: "CRELEASE_VAULT",
        resolutionRouteId: "CRESOLVE_VAULT",
        adminAddress: ADMIN,
        feeAddress: FEE,
      });
      await escrow.recordFunding({
        agreementId: id,
        newFundedAmount: "10000000000",
      });

      await expect(
        escrow.submitDelivery({
          agreementId: id,
          milestoneIndex: 0,
          creatorAddress: CREATOR,
          evidence: [
            { criterionId: "desktop", reference: "https://preview.example/d" },
            { criterionId: "source", reference: "https://preview.example/s" },
          ],
          submittedAtSec: 2000n,
          lockedDeliveryUrl: "http://insecure.example/file.zip",
        }),
      ).rejects.toThrow("https://");

      await escrow.submitDelivery({
        agreementId: id,
        milestoneIndex: 0,
        creatorAddress: CREATOR,
        evidence: [
          { criterionId: "desktop", reference: "https://preview.example/d" },
          { criterionId: "source", reference: "https://preview.example/s" },
        ],
        submittedAtSec: 2000n,
        lockedDeliveryUrl: "https://vault.example/design-final.zip",
        lockedDeliveryPreview: "Preview: editable Figma + SVG kit",
        lockedDeliveryNote: "Source files ready.",
      });

      // Creator always sees their own uploaded deliverable.
      const creatorView = await escrow.getAgreementForViewer({
        agreementId: id,
        viewerAddress: CREATOR,
        viewerOwnerId: creatorOwnerId,
        nowSec: 2100n,
      });
      expect(creatorView?.milestones[0]?.hasLockedDelivery).toBe(true);
      expect(creatorView?.milestones[0]?.unlockedDelivery).toEqual({
        url: "https://vault.example/design-final.zip",
        note: "Source files ready.",
      });

      // Client sees preview only while in review.
      const clientReview = await escrow.getAgreementForViewer({
        agreementId: id,
        viewerAddress: CLIENT,
        viewerOwnerId: clientOwnerId,
        nowSec: 2100n,
      });
      expect(clientReview?.milestones[0]?.hasLockedDelivery).toBe(true);
      expect(clientReview?.milestones[0]?.deliveryPreview).toBe(
        "Preview: editable Figma + SVG kit",
      );
      expect(clientReview?.milestones[0]?.unlockedDelivery).toBeUndefined();

      // Approval alone MUST NOT unlock the deliverable.
      await escrow.recordApproval({
        agreementId: id,
        milestoneIndex: 0,
        clientAddress: CLIENT,
      });
      const clientApproved = await escrow.getAgreementForViewer({
        agreementId: id,
        viewerAddress: CLIENT,
        viewerOwnerId: clientOwnerId,
        nowSec: 2200n,
      });
      expect(clientApproved?.milestones[0]?.unlockedDelivery).toBeUndefined();

      // Releasing on-chain unlocks the final deliverable for the client.
      await escrow.recordRelease({
        agreementId: id,
        milestoneIndex: 0,
        releasedAmount: "3988000000",
        escrowFee: "12000000",
        credits: [
          { address: CREATOR, amount: "2791600000" },
          { address: COLLAB, amount: "1196400000" },
        ],
        txHash: "d".repeat(64),
        ledger: 300n,
      });
      const clientReleased = await escrow.getAgreementForViewer({
        agreementId: id,
        viewerAddress: CLIENT,
        viewerOwnerId: clientOwnerId,
        nowSec: 2300n,
      });
      expect(clientReleased?.milestones[0]?.unlockedDelivery).toEqual({
        url: "https://vault.example/design-final.zip",
        note: "Source files ready.",
      });
    });
  },
);
