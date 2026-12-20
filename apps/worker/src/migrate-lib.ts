import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Sql } from "postgres";

const SCHEMA_RE = /^[a-z][a-z0-9_]{0,62}$/;
const MIGRATION_FILE_RE = /^\d{3}_[a-z0-9_]+\.sql$/;

const DEFAULT_SQL_DIR = fileURLToPath(
  new URL("../../../packages/database/sql", import.meta.url),
);

export type MigrationResult = {
  schema: string;
  applied: string[];
  skipped: string[];
};

export type RunMigrationsOptions = {
  schema?: string;
  sqlDir?: string;
};

function normalizeSql(content: string): string {
  return content.replaceAll("\r\n", "\n");
}

function checksumSql(normalizedContent: string): string {
  return createHash("sha256").update(normalizedContent, "utf8").digest("hex");
}

export async function runMigrations(
  client: Sql,
  options?: RunMigrationsOptions,
): Promise<MigrationResult> {
  const schema = options?.schema ?? "public";
  if (!SCHEMA_RE.test(schema)) {
    throw new Error("Invalid workspace schema");
  }
  const sqlDir = options?.sqlDir ?? DEFAULT_SQL_DIR;

  const entries = await readdir(sqlDir);
  const files = entries
    .filter((name) => MIGRATION_FILE_RE.test(name))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const migrations = await Promise.all(
    files.map(async (version) => {
      const raw = await readFile(join(sqlDir, version), "utf8");
      const content = normalizeSql(raw);
      return {
        version,
        content,
        checksum: checksumSql(content),
      };
    }),
  );

  return client.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${"novo_schema_migrations:" + schema}))`;
    if (schema !== "public") {
      await tx.unsafe(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    }
    await tx.unsafe(`SET LOCAL search_path TO "${schema}"`);
    await tx.unsafe(`
      CREATE TABLE IF NOT EXISTS novo_schema_migrations (
        version text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
      )
    `);

    const existingRows = await tx<{ version: string; checksum: string }[]>`
      SELECT version, checksum FROM novo_schema_migrations
    `;
    const recorded = new Map(
      existingRows.map((row) => [row.version, row.checksum]),
    );

    const applied: string[] = [];
    const skipped: string[] = [];

    for (const migration of migrations) {
      const priorChecksum = recorded.get(migration.version);
      if (priorChecksum !== undefined) {
        if (priorChecksum !== migration.checksum) {
          throw new Error(
            `Migration checksum mismatch for ${migration.version} in schema ${schema}`,
          );
        }
        skipped.push(migration.version);
        continue;
      }
      await tx.unsafe(migration.content);
      await tx`
        INSERT INTO novo_schema_migrations (version, checksum)
        VALUES (${migration.version}, ${migration.checksum})
      `;
      applied.push(migration.version);
    }

    return { schema, applied, skipped };
  });
}
