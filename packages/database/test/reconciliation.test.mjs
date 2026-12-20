import { describe, expect, test } from "vitest";
import { testStore } from "./fixture.mjs";

const network = "Test SDF Network ; September 2015";
const contractId = "CBJ33LM3DCYJHM5ECKZWGTQTLNSPTSNOLE63W2JGFQUCCYI7L5PRK4BV";
const asset = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "reconciliation store and transactional outbox",
  () => {
    const { direct, reconciliation, pg } = testStore();

    async function createOwner(address) {
      const [row] = await pg`
        INSERT INTO workspace_accounts (network, address)
        VALUES (${network}, ${address})
        RETURNING id
      `;
      return row.id;
    }

    test("handles 50 concurrent copies of one verified paid event with one transition and one notice per participant", async () => {
      const creator = "GCONC_CREATOR";
      const collaborator = "GCONC_COLLAB";
      const event = {
        network,
        contractId,
        onChainId: 1n,
        status: "paid",
        creator,
        asset,
        basePrice: "5000000000",
        expiresAt: 1000n,
        payer: "GCONC_PAYER",
        paidPrice: "4500000000",
        paidAt: 900n,
        verifiedLedger: 6343900n,
        txHash: "a".repeat(64),
        credits: [
          {
            position: 0,
            recipient: creator,
            bps: 7000,
            amount: "3150000000",
          },
          {
            position: 1,
            recipient: collaborator,
            bps: 3000,
            amount: "1350000000",
          },
        ],
      };

      const results = await Promise.all(
        Array.from({ length: 50 }, () =>
          reconciliation.applyVerifiedSettlement(event),
        ),
      );

      expect(results.filter((r) => r.transitioned)).toHaveLength(1);
      expect(results.filter((r) => !r.transitioned)).toHaveLength(49);
      expect(
        await pg`SELECT * FROM verified_settlements WHERE on_chain_id = 1`,
      ).toHaveLength(1);
      expect(
        await pg`SELECT * FROM verified_credits WHERE on_chain_id = 1`,
      ).toHaveLength(2);
      expect(
        await pg`SELECT * FROM workspace_notifications WHERE on_chain_id = 1`,
      ).toHaveLength(2);
    });

    test("rolls back projection and credits when outbox write fails", async () => {
      const event = {
        network,
        contractId,
        onChainId: 2n,
        status: "paid",
        creator: "GROLL_CREATOR",
        asset,
        basePrice: "1000000000",
        expiresAt: 2000n,
        payer: "GROLL_PAYER",
        paidPrice: "1000000000",
        paidAt: 1500n,
        verifiedLedger: 6343910n,
        credits: [
          {
            position: 0,
            recipient: "GROLL_CREATOR",
            bps: 10000,
            amount: "1000000000",
          },
        ],
      };

      await expect(
        reconciliation.applyVerifiedSettlement(event, {
          beforeOutbox: async () => {
            throw new Error("Simulated outbox failure");
          },
        }),
      ).rejects.toThrow("Simulated outbox failure");

      expect(
        await pg`SELECT * FROM verified_settlements WHERE on_chain_id = 2`,
      ).toHaveLength(0);
      expect(
        await pg`SELECT * FROM verified_credits WHERE on_chain_id = 2`,
      ).toHaveLength(0);
      expect(
        await pg`SELECT * FROM workspace_notifications WHERE on_chain_id = 2`,
      ).toHaveLength(0);

      const retried = await reconciliation.applyVerifiedSettlement(event);
      expect(retried.transitioned).toBe(true);
      expect(retried.notificationsCreated).toBe(1);
    });

    test("preserves paid finality after expiry and enforces personal vs team income and collaborator scoping", async () => {
      const creatorAddr = "GTEAM_CREATOR";
      const collabAddr = "GTEAM_COLLAB";
      const creatorOwnerId = await createOwner(creatorAddr);
      const collabOwnerId = await createOwner(collabAddr);

      await direct.saveLinkMetadata({
        network,
        contractId,
        onChainId: 3n,
        ownerId: creatorOwnerId,
        merchantName: "Studio Norte",
        title: "Brand Sprint",
        recipientLabels: {
          [creatorAddr]: "Ana (Lead)",
          [collabAddr]: "Leo (Design)",
        },
      });

      // Observed as paid AFTER expiresAt.
      const paidResult = await reconciliation.applyVerifiedSettlement({
        network,
        contractId,
        onChainId: 3n,
        status: "paid",
        creator: creatorAddr,
        asset,
        basePrice: "5000000000",
        expiresAt: 1000n,
        payer: "GTEAM_PAYER",
        paidPrice: "5000000000",
        paidAt: 999n,
        verifiedLedger: 6344000n,
        credits: [
          {
            position: 0,
            recipient: creatorAddr,
            bps: 7000,
            amount: "3500000000",
          },
          {
            position: 1,
            recipient: collabAddr,
            bps: 3000,
            amount: "1500000000",
          },
        ],
      });
      expect(paidResult.transitioned).toBe(true);

      // Replaying as expired must never downgrade paid status or duplicate notices.
      const replayExpired = await reconciliation.applyVerifiedSettlement({
        network,
        contractId,
        onChainId: 3n,
        status: "expired",
        creator: creatorAddr,
        asset,
        basePrice: "5000000000",
        expiresAt: 1000n,
        verifiedLedger: 6344050n,
        credits: [],
      });
      expect(replayExpired).toEqual({
        transitioned: false,
        status: "paid",
        notificationsCreated: 0,
      });

      const ownerSummary = await reconciliation.getDashboardSummary({
        network,
        contractId,
        viewerAddress: creatorAddr,
        viewerOwnerId: creatorOwnerId,
      });
      expect(ownerSummary.totals).toEqual({
        personalReceived: "3500000000",
        teamGrossManaged: "5000000000",
        escrowHeld: "0",
        novoFees: "0",
      });
      expect(ownerSummary.items[0]).toMatchObject({
        onChainId: 3n,
        role: "owner",
        status: "paid",
        grossPrice: "5000000000",
        ownCredit: "3500000000",
      });
      expect(ownerSummary.items[0].allCredits).toEqual([
        {
          position: 0,
          recipient: creatorAddr,
          bps: 7000,
          amount: "3500000000",
          label: "Ana (Lead)",
        },
        {
          position: 1,
          recipient: collabAddr,
          bps: 3000,
          amount: "1500000000",
          label: "Leo (Design)",
        },
      ]);

      // Collaborator sees gross + personal credit only, never other recipients or private labels.
      const collabSummary = await reconciliation.getDashboardSummary({
        network,
        contractId,
        viewerAddress: collabAddr,
        viewerOwnerId: collabOwnerId,
      });
      expect(collabSummary.totals).toEqual({
        personalReceived: "1500000000",
        teamGrossManaged: "0",
        escrowHeld: "0",
        novoFees: "0",
      });
      expect(collabSummary.items[0]).toMatchObject({
        onChainId: 3n,
        role: "collaborator",
        grossPrice: "5000000000",
        ownCredit: "1500000000",
        ownBps: 3000,
      });
      expect(collabSummary.items[0].allCredits).toBeUndefined();
      const serialized = JSON.stringify(collabSummary, (_, v) =>
        typeof v === "bigint" ? v.toString() : v,
      );
      expect(serialized).not.toContain("Ana (Lead)");
      expect(serialized).not.toContain("Leo (Design)");
      expect(serialized).not.toContain("3500000000");

      // Status filter does not zero out confirmed income totals.
      const expiredFilter = await reconciliation.getDashboardSummary({
        network,
        contractId,
        viewerAddress: creatorAddr,
        viewerOwnerId: creatorOwnerId,
        status: "expired",
      });
      expect(expiredFilter.items).toHaveLength(0);
      expect(expiredFilter.totals.personalReceived).toBe("3500000000");
    });

    test("tracks non-regressing cursors, retention gaps and replay-safe notification delivery", async () => {
      await reconciliation.updateCursor({
        network,
        contractId,
        lastVerifiedLedger: 6344200n,
        lastScannedId: 3n,
        retentionGap: true,
        gapReason: "link:1 missing from RPC",
      });
      const regressed = await reconciliation.updateCursor({
        network,
        contractId,
        lastVerifiedLedger: 6344100n,
        lastScannedId: 1n,
        retentionGap: true,
        gapReason: "link:1 missing from RPC",
      });
      expect(regressed.lastVerifiedLedger).toBe(6344200n);
      expect(regressed.lastScannedId).toBe(3n);
      expect(regressed.retentionGap).toBe(true);

      const seen = [];
      let failOnce = true;
      await expect(
        reconciliation.deliverPendingNotifications(network, async (notice) => {
          seen.push(notice.id);
          if (failOnce) {
            failOnce = false;
            throw new Error("crash before ack");
          }
        }),
      ).rejects.toThrow("crash before ack");

      const firstId = seen[0];
      const count = await reconciliation.deliverPendingNotifications(
        network,
        async (notice) => {
          seen.push(notice.id);
        },
      );
      expect(count).toBeGreaterThan(0);
      // The failed first notice was retried with the exact same row id.
      expect(seen[1]).toBe(firstId);
      // No pending rows left after completion.
      expect(
        await reconciliation.deliverPendingNotifications(
          network,
          async () => {},
        ),
      ).toBe(0);
    });
  },
);
