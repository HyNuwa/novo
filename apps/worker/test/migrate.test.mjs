import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { runMigrations } from "../src/migrate-lib.ts";

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)("runMigrations", () => {
  it("applies 001-006 idempotently and rejects checksum drift", async () => {
    const password = process.env.NOVO_LOCAL_DB_PASSWORD;
    const schema = "mig_" + crypto.randomUUID().replaceAll("-", "");
    const admin = postgres({
      host: "127.0.0.1",
      port: 55432,
      database: "novo",
      username: "novo",
      password,
      max: 1,
    });
    const sqlDir = await mkdtemp(join(tmpdir(), "novo-mig-"));

    try {
      const first = await runMigrations(admin, { schema });
      expect(first.schema).toBe(schema);
      expect(first.applied).toEqual([
        "001_identity.sql",
        "002_direct_checkout.sql",
        "003_reconciliation.sql",
        "004_protected_escrow.sql",
        "005_saved_teams.sql",
        "006_locked_deliverables.sql",
      ]);
      expect(first.skipped).toEqual([]);

      const tables = await admin`
          SELECT table_name
          FROM information_schema.tables
          WHERE table_schema = ${schema}
          ORDER BY table_name
        `;
      const names = tables.map((r) => r.table_name);
      expect(names).toContain("workspace_accounts");
      expect(names).toContain("direct_links");
      expect(names).toContain("verified_settlements");
      expect(names).toContain("protected_agreements");
      expect(names).toContain("saved_teams");
      expect(names).toContain("novo_schema_migrations");

      const second = await runMigrations(admin, { schema });
      expect(second.applied).toEqual([]);
      expect(second.skipped).toEqual(first.applied);

      await writeFile(
        join(sqlDir, "001_identity.sql"),
        "-- altered migration content\n",
        "utf8",
      );
      await expect(runMigrations(admin, { schema, sqlDir })).rejects.toThrow(
        "Migration checksum mismatch for 001_identity.sql",
      );
    } finally {
      await rm(sqlDir, { recursive: true, force: true });
      await admin`DROP SCHEMA IF EXISTS ${admin(schema)} CASCADE`;
      await admin.end({ timeout: 5 });
    }
  });
});
