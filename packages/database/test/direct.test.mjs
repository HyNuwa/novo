import { describe, expect, test } from "vitest";
import { testStore } from "./fixture.mjs";

const network = "Test SDF Network ; September 2015";
const contractId = "CBJ33LM3DCYJHM5ECKZWGTQTLNSPTSNOLE63W2JGFQUCCYI7L5PRK4BV";

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "direct checkout store",
  () => {
    const { direct, pg } = testStore();

    async function createOwner(address) {
      const [row] = await pg`
        INSERT INTO workspace_accounts (network, address)
        VALUES (${network}, ${address})
        RETURNING id
      `;
      return row.id;
    }

    test("keeps owner and recipient labels out of public reads and scopes owner listings", async () => {
      const ownerA = await createOwner("GOWNER_A");
      const ownerB = await createOwner("GOWNER_B");

      await direct.saveLinkMetadata({
        network,
        contractId,
        onChainId: 1n,
        ownerId: ownerA,
        merchantName: "Studio Norte",
        title: "Brand Sprint",
        recipientLabels: { GRECIP1: "Ana (Lead)", GRECIP2: "Leo (Dev)" },
      });

      await direct.saveLinkMetadata({
        network,
        contractId,
        onChainId: 2n,
        ownerId: ownerB,
        merchantName: "Studio Sur",
        title: "Site Launch",
        recipientLabels: { GRECIP3: "Mica" },
      });

      const pub = await direct.getPublicLink(network, contractId, 1n);
      expect(pub).toEqual({
        merchantName: "Studio Norte",
        title: "Brand Sprint",
      });
      expect(Object.keys(pub).sort()).toEqual(["merchantName", "title"]);
      expect(
        await direct.getPublicLink(network, contractId, 999n),
      ).toBeUndefined();

      const ownerALinks = await direct.listOwnerLinks(
        ownerA,
        network,
        contractId,
      );
      expect(ownerALinks).toHaveLength(1);
      expect(ownerALinks[0]).toMatchObject({
        onChainId: 1n,
        merchantName: "Studio Norte",
        title: "Brand Sprint",
        recipientLabels: { GRECIP1: "Ana (Lead)", GRECIP2: "Leo (Dev)" },
      });

      await expect(
        direct.saveLinkMetadata({
          network,
          contractId,
          onChainId: 1n,
          ownerId: ownerB,
          merchantName: "Hijack",
          title: "Hijack",
          recipientLabels: {},
        }),
      ).rejects.toThrow();
    });

    test("enforces single pending attempt per payer and link, idempotency, retries and large prices", async () => {
      const largePrice = "90071992547409931234"; // exceeds Number.MAX_SAFE_INTEGER
      const first = await direct.recordPendingAttempt({
        network,
        contractId,
        onChainId: 10n,
        txHash: "hash_1",
        payer: "GPAYER_1",
        authorizedPrice: largePrice,
      });
      expect(first.status).toBe("pending");
      expect(first.authorizedPrice).toBe(largePrice);
      expect(first.ledger).toBeUndefined();

      // Same txHash is idempotent.
      const again = await direct.recordPendingAttempt({
        network,
        contractId,
        onChainId: 10n,
        txHash: "hash_1",
        payer: "GPAYER_1",
        authorizedPrice: largePrice,
      });
      expect(again.txHash).toBe("hash_1");
      expect(again.status).toBe("pending");

      // Competing txHash for the same payer and link is blocked while pending.
      await expect(
        direct.recordPendingAttempt({
          network,
          contractId,
          onChainId: 10n,
          txHash: "hash_2",
          payer: "GPAYER_1",
          authorizedPrice: largePrice,
        }),
      ).rejects.toThrow("Payment attempt already pending");

      // A different payer can submit concurrently for the same link.
      const otherPayer = await direct.recordPendingAttempt({
        network,
        contractId,
        onChainId: 10n,
        txHash: "hash_other",
        payer: "GPAYER_2",
        authorizedPrice: largePrice,
      });
      expect(otherPayer.status).toBe("pending");

      // Failing the first attempt allows a fresh retry attempt.
      const failed = await direct.resolveAttempt(network, "hash_1", "failed");
      expect(failed?.status).toBe("failed");
      // Resolving a non-pending attempt is a no-op.
      expect(
        await direct.resolveAttempt(network, "hash_1", "confirmed", 99n),
      ).toBeUndefined();

      const retry = await direct.recordPendingAttempt({
        network,
        contractId,
        onChainId: 10n,
        txHash: "hash_retry",
        payer: "GPAYER_1",
        authorizedPrice: largePrice,
      });
      expect(retry.status).toBe("pending");

      const confirmed = await direct.resolveAttempt(
        network,
        "hash_retry",
        "confirmed",
        6343844n,
      );
      expect(confirmed?.status).toBe("confirmed");
      expect(confirmed?.ledger).toBe(6343844n);

      const latest = await direct.getLatestAttempt(
        network,
        contractId,
        10n,
        "GPAYER_1",
      );
      expect(latest?.txHash).toBe("hash_retry");
      expect(latest?.status).toBe("confirmed");
      expect(latest?.ledger).toBe(6343844n);

      const byHash = await direct.getAttemptByHash(network, "hash_retry");
      expect(byHash?.authorizedPrice).toBe(largePrice);
    });

    test("stores locked deliverables separately from public metadata and rejects non-HTTPS URLs", async () => {
      const ownerVault = await createOwner("GOWNER_VAULT");

      await expect(
        direct.saveLinkMetadata({
          network,
          contractId,
          onChainId: 99n,
          ownerId: ownerVault,
          merchantName: "Studio Vault",
          title: "Bad URL",
          recipientLabels: {},
          deliveryUrl: "javascript:alert(1)",
        }),
      ).rejects.toThrow("https://");

      const saved = await direct.saveLinkMetadata({
        network,
        contractId,
        onChainId: 100n,
        ownerId: ownerVault,
        merchantName: "Studio Vault",
        title: "Brand Kit",
        recipientLabels: { GRECIP1: "Studio" },
        deliveryPreview: "Figma file + 18 SVG exports",
        deliveryUrl: "https://files.example.com/brand-kit.zip",
        deliveryNote: "Includes commercial license.",
      });
      expect(saved.hasLockedDelivery).toBe(true);
      expect(saved.deliveryPreview).toBe("Figma file + 18 SVG exports");
      expect("deliveryUrl" in saved).toBe(false);

      const pub = await direct.getPublicLink(network, contractId, 100n);
      expect(pub).toEqual({
        merchantName: "Studio Vault",
        title: "Brand Kit",
        hasLockedDelivery: true,
        deliveryPreview: "Figma file + 18 SVG exports",
      });
      expect("deliveryUrl" in pub).toBe(false);
      expect("deliveryNote" in pub).toBe(false);

      const unlocked = await direct.getUnlockedDelivery(
        network,
        contractId,
        100n,
      );
      expect(unlocked).toEqual({
        url: "https://files.example.com/brand-kit.zip",
        note: "Includes commercial license.",
        preview: "Figma file + 18 SVG exports",
      });
    });
  },
);
