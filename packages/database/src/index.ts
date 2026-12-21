import type { WorkspaceStore } from "@novo/identity";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";

export {
  createDatabaseClient,
  parseDatabaseConfig,
  type DatabaseClientOptions,
  type DatabaseConfig,
  type DatabaseSslMode,
} from "./connection";

export {
  directCheckoutStore,
  localDirectCheckoutStore,
  type DirectCheckoutStore,
  type OwnerLinkRecord,
  type PaymentAttemptRecord,
  type PaymentAttemptStatus,
  type PublicLinkMetadata,
  type RecordPendingAttemptInput,
  type SaveLinkMetadataInput,
  type UnlockedDelivery,
} from "./direct";

export {
  reconciliationStore,
  localReconciliationStore,
  type ApplyVerifiedSettlementInput,
  type DashboardActivityItem,
  type DashboardCreditView,
  type DashboardSummary,
  type NotificationKind,
  type ReconciliationCursor,
  type ReconciliationStore,
  type SettlementProjectionStatus,
  type VerifiedCreditInput,
  type WorkspaceNotification,
} from "./reconciliation";

export {
  localProtectedEscrowStore,
  protectedEscrowStore,
  type AgreementStatus,
  type CreateEscrowDraftInput,
  type EffectiveMilestoneStatus,
  type EscrowAgreementView,
  type EscrowAttemptAction,
  type EscrowAttemptRecord,
  type EscrowAttemptStatus,
  type EscrowCredit,
  type EscrowCriterion,
  type EscrowEvidenceItem,
  type EscrowFeedbackView,
  type EscrowMilestoneView,
  type EscrowRecipient,
  type EscrowSubmissionView,
  type EscrowViewerRole,
  type ProtectedEscrowStore,
  type StoredMilestoneStatus,
} from "./escrow";

export {
  localSavedTeamsStore,
  savedTeamsStore,
  type SavedTeamRecipient,
  type SavedTeamRecord,
  type SavedTeamsStore,
} from "./teams";

export function localWorkspaceStore(password: string, schema = "public") {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema))
    throw new Error("Invalid workspace schema");
  return workspaceStore(
    postgres({
      host: "127.0.0.1",
      port: 55432,
      database: "novo",
      username: "novo",
      password,
      connection: { options: "-c search_path=" + schema },
      max: 4,
      idle_timeout: 20,
      connect_timeout: 3,
    }),
  );
}

export function workspaceStore(client: Sql): WorkspaceStore {
  const db = drizzle(client);
  return {
    async issue(digest, expires) {
      await db.execute(
        sql`insert into login_challenges values (${digest}, to_timestamp(${expires}))`,
      );
    },
    async redeem(digest, wallet, sessionHash) {
      return db.transaction(async (tx) => {
        const [challenge] = await tx.execute(sql`
          delete from login_challenges where digest = ${digest}
          and expires_at > clock_timestamp() returning digest`);
        if (!challenge) throw new Error("Invalid challenge");
        const [owner] = await tx.execute<{ id: string }>(sql`
          insert into workspace_accounts (network, address)
          values (${wallet.network}, ${wallet.account})
          on conflict (network, address) do update set address = excluded.address
          returning id`);
        if (!owner) throw new Error("Missing workspace");
        await tx.execute(sql`
          insert into workspace_sessions values
          (${sessionHash}, ${owner.id}, clock_timestamp() + interval '1 hour')`);
        return owner.id;
      });
    },

    async session(sessionHash) {
      const [owner] = await db.execute<{
        id: string;
        account: string;
        network: string;
      }>(sql`
        select a.id, a.address as account, a.network from workspace_sessions s
        join workspace_accounts a on a.id = s.owner_id
        where s.digest = ${sessionHash} and s.expires_at > clock_timestamp()`);
      return owner;
    },

    async revoke(sessionHash) {
      await db.execute(
        sql`delete from workspace_sessions where digest = ${sessionHash}`,
      );
    },
  };
}
