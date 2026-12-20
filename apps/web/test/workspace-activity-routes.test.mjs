import { describe, expect, test } from "vitest";
import { NextRequest } from "next/server";
import { createIdentity } from "@novo/identity";
import { wallet as makeWallet } from "../../../packages/identity/test/wallet";
import { testStore } from "../../../packages/database/test/fixture.mjs";
import { authRoutes } from "../lib/auth";
import { TESTNET_DIRECT_PIN } from "../lib/direct-settlement";
import { workspaceActivityRoutes } from "../lib/workspace-activity-routes";

const origin = "https://novo.test";

function req(path, method, cookie, headers = {}, body) {
  return new NextRequest(origin + path, {
    method,
    headers: {
      origin,
      cookie,
      "content-type": "application/json",
      ...extra(headers),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function extra(h) {
  return h;
}

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "workspace activity and notification routes",
  () => {
    const { store, direct, reconciliation } = testStore();
    const signer = makeWallet();
    const identity = createIdentity(signer.key, "novo.test", store);
    const authApi = authRoutes(origin, identity);
    const api = workspaceActivityRoutes({
      origin,
      auth: identity,
      reconciliation,
    });

    async function signIn(w) {
      const ch = await authApi.challenge(
        req(
          "/api/auth/challenge",
          "POST",
          "",
          {},
          { account: w.account, network: w.network },
        ),
      );
      const { xdr } = await ch.json();
      const proof = ch.cookies.get("__Host-novo-challenge").value;
      const v = await authApi.verify(
        req(
          "/api/auth/verify",
          "POST",
          `__Host-novo-challenge=${proof}`,
          {},
          {
            account: w.account,
            network: w.network,
            signedXdr: w.sign(xdr),
          },
        ),
      );
      const { accountId } = await v.json();
      return {
        ownerId: accountId,
        cookie: `__Host-novo-session=${v.cookies.get("__Host-novo-session").value}`,
        headers: {
          "x-novo-account": w.account,
          "x-novo-network": w.network,
        },
      };
    }

    test("scopes income, activity filters, retention gaps and notifications per authenticated participant", async () => {
      const alice = makeWallet();
      const bob = makeWallet();
      const aliceSession = await signIn(alice);
      const bobSession = await signIn(bob);

      // Unauthenticated, invalid status, and bad origin fail closed.
      expect(
        (await api.activity(req("/api/workspace/activity", "GET", ""))).status,
      ).toBe(401);
      expect(
        (
          await api.activity(
            req("/api/workspace/activity", "GET", aliceSession.cookie, {
              ...aliceSession.headers,
              origin: "https://evil.test",
            }),
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await api.activity(
            req(
              "/api/workspace/activity?status=bogus",
              "GET",
              aliceSession.cookie,
              aliceSession.headers,
            ),
          )
        ).status,
      ).toBe(400);

      await direct.saveLinkMetadata({
        network: TESTNET_DIRECT_PIN.network,
        contractId: TESTNET_DIRECT_PIN.contractId,
        onChainId: 1n,
        ownerId: aliceSession.ownerId,
        merchantName: "Studio Norte",
        title: "Brand Sprint",
        recipientLabels: {
          [alice.account]: "Ana (Lead)",
          [bob.account]: "Leo (Design)",
        },
      });
      await reconciliation.applyVerifiedSettlement({
        network: TESTNET_DIRECT_PIN.network,
        contractId: TESTNET_DIRECT_PIN.contractId,
        onChainId: 1n,
        status: "paid",
        creator: alice.account,
        asset: TESTNET_DIRECT_PIN.usdcSac,
        basePrice: "5000000000",
        expiresAt: 5000n,
        payer: makeWallet().account,
        paidPrice: "5000000000",
        paidAt: 1800n,
        verifiedLedger: 6344500n,
        txHash: "c".repeat(64),
        credits: [
          {
            position: 0,
            recipient: alice.account,
            bps: 7000,
            amount: "3500000000",
          },
          {
            position: 1,
            recipient: bob.account,
            bps: 3000,
            amount: "1500000000",
          },
        ],
      });
      await reconciliation.updateCursor({
        network: TESTNET_DIRECT_PIN.network,
        contractId: TESTNET_DIRECT_PIN.contractId,
        lastVerifiedLedger: 6344500n,
        lastScannedId: 1n,
        retentionGap: true,
        gapReason: "Cursor lag detected",
      });

      const ownerRes = await api.activity(
        req(
          "/api/workspace/activity",
          "GET",
          aliceSession.cookie,
          aliceSession.headers,
        ),
      );
      expect(ownerRes.status).toBe(200);
      expect(ownerRes.headers.get("cache-control")).toContain("no-store");
      const ownerBody = await ownerRes.json();
      expect(ownerBody.cursor).toMatchObject({
        lastVerifiedLedger: "6344500",
        retentionGap: true,
        gapReason: "Cursor lag detected",
      });
      expect(ownerBody.totals).toEqual({
        personalReceived: "3500000000",
        teamGrossManaged: "5000000000",
        escrowHeld: "0",
        novoFees: "0",
      });
      expect(ownerBody.items[0].allCredits).toHaveLength(2);
      expect(ownerBody.items[0].allCredits[1].label).toBe("Leo (Design)");

      // Filtering to expired hides paid item without altering confirmed totals.
      const filtered = await (
        await api.activity(
          req(
            "/api/workspace/activity?status=expired",
            "GET",
            aliceSession.cookie,
            aliceSession.headers,
          ),
        )
      ).json();
      expect(filtered.items).toHaveLength(0);
      expect(filtered.totals.personalReceived).toBe("3500000000");

      // Collaborator sees gross + personal credit only, never private labels or owner credit.
      const collabBody = await (
        await api.activity(
          req(
            "/api/workspace/activity",
            "GET",
            bobSession.cookie,
            bobSession.headers,
          ),
        )
      ).json();
      expect(collabBody.totals).toEqual({
        personalReceived: "1500000000",
        teamGrossManaged: "0",
        escrowHeld: "0",
        novoFees: "0",
      });
      expect(collabBody.items[0]).toMatchObject({
        role: "collaborator",
        ownCredit: "1500000000",
        ownBps: 3000,
      });
      expect(collabBody.items[0].allCredits).toBeUndefined();
      expect(JSON.stringify(collabBody)).not.toContain("Ana (Lead)");
      expect(JSON.stringify(collabBody)).not.toContain("Leo (Design)");
      expect(JSON.stringify(collabBody)).not.toContain("3500000000");

      // Notifications are scoped per participant; cross-account markRead returns 404.
      const ownerNotices = await (
        await api.notifications(
          req(
            "/api/workspace/notifications",
            "GET",
            aliceSession.cookie,
            aliceSession.headers,
          ),
        )
      ).json();
      expect(ownerNotices.unreadCount).toBe(1);
      const ownerNoticeId = ownerNotices.notifications[0].id;

      const bobAttempt = await api.markRead(
        req(
          `/api/workspace/notifications/${ownerNoticeId}/read`,
          "POST",
          bobSession.cookie,
          bobSession.headers,
          {},
        ),
        ownerNoticeId,
      );
      expect(bobAttempt.status).toBe(404);

      const okRead = await api.markRead(
        req(
          `/api/workspace/notifications/${ownerNoticeId}/read`,
          "POST",
          aliceSession.cookie,
          aliceSession.headers,
          {},
        ),
        ownerNoticeId,
      );
      expect(okRead.status).toBe(200);

      const afterRead = await (
        await api.notifications(
          req(
            "/api/workspace/notifications",
            "GET",
            aliceSession.cookie,
            aliceSession.headers,
          ),
        )
      ).json();
      expect(afterRead.unreadCount).toBe(0);

      // Wallet header switch revokes session.
      const switched = await api.activity(
        req("/api/workspace/activity", "GET", aliceSession.cookie, {
          "x-novo-account": bob.account,
          "x-novo-network": alice.network,
        }),
      );
      expect(switched.status).toBe(401);
    });
  },
);
