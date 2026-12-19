import type { WorkspaceStore } from "@novo/identity";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import type { Sql } from "postgres";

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
