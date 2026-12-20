import { describe, expect, it } from "vitest";
import { createDatabaseClient, parseDatabaseConfig } from "../src/connection";

describe("parseDatabaseConfig", () => {
  it("prefers DATABASE_URL over NOVO_LOCAL_DB_PASSWORD", () => {
    const config = parseDatabaseConfig({
      DATABASE_URL: "postgresql://user:pass@db.example.internal:5432/novo",
      NOVO_LOCAL_DB_PASSWORD: "ignored-local-password",
      NOVO_DB_SCHEMA: "pilot_a",
      NOVO_DB_SSL: "require",
    });

    expect(config).toEqual({
      kind: "url",
      url: "postgresql://user:pass@db.example.internal:5432/novo",
      schema: "pilot_a",
      pgOptions: "-c search_path=pilot_a",
      max: 4,
      idleTimeout: 20,
      connectTimeout: 5,
      ssl: "require",
    });
  });

  it("supports postgres:// URLs and all valid NOVO_DB_SSL modes", () => {
    const prefer = parseDatabaseConfig({
      DATABASE_URL: "postgres://user:pass@localhost:5432/novo",
      NOVO_DB_SSL: "prefer",
    });
    expect(prefer.kind === "url" ? prefer.ssl : undefined).toBe("prefer");

    const disabled = parseDatabaseConfig({
      DATABASE_URL: "postgres://user:pass@localhost:5432/novo",
      NOVO_DB_SSL: "disable",
    });
    expect(disabled.kind === "url" ? disabled.ssl : undefined).toBe(false);

    const omitted = parseDatabaseConfig({
      DATABASE_URL: "postgres://user:pass@localhost:5432/novo",
    });
    expect(omitted.kind === "url" && "ssl" in omitted).toBe(false);
  });

  it("rejects invalid URL protocol and invalid SSL mode", () => {
    expect(() =>
      parseDatabaseConfig({ DATABASE_URL: "http://localhost:5432/novo" }),
    ).toThrow("Invalid DATABASE_URL protocol");
    expect(() => parseDatabaseConfig({ DATABASE_URL: "not-a-url" })).toThrow(
      "Invalid DATABASE_URL",
    );
    expect(() =>
      parseDatabaseConfig({
        DATABASE_URL: "postgresql://user:pass@localhost:5432/novo",
        NOVO_DB_SSL: "allow",
      }),
    ).toThrow("Invalid NOVO_DB_SSL value");
  });

  it("validates schema identifiers and includes statementTimeoutMs", () => {
    expect(() =>
      parseDatabaseConfig({
        NOVO_LOCAL_DB_PASSWORD: "secret",
        NOVO_DB_SCHEMA: "public; DROP TABLE users",
      }),
    ).toThrow("Invalid workspace schema");
    expect(() =>
      parseDatabaseConfig({
        NOVO_LOCAL_DB_PASSWORD: "secret",
        NOVO_DB_SCHEMA: "Uppercase",
      }),
    ).toThrow("Invalid workspace schema");

    const config = parseDatabaseConfig(
      { NOVO_LOCAL_DB_PASSWORD: "secret", NOVO_DB_SCHEMA: "novo_monitor" },
      { max: 2, connectTimeout: 3, statementTimeoutMs: 30_000 },
    );
    expect(config).toEqual({
      kind: "local",
      host: "127.0.0.1",
      port: 55432,
      database: "novo",
      username: "novo",
      password: "secret",
      schema: "novo_monitor",
      pgOptions: "-c search_path=novo_monitor -c statement_timeout=30000",
      max: 2,
      idleTimeout: 20,
      connectTimeout: 3,
    });
  });

  it("throws when neither DATABASE_URL nor NOVO_LOCAL_DB_PASSWORD is set", () => {
    expect(() => parseDatabaseConfig({})).toThrow(
      "Set DATABASE_URL or NOVO_LOCAL_DB_PASSWORD for PostgreSQL",
    );
  });
});

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)(
  "createDatabaseClient",
  () => {
    it("connects via DATABASE_URL and applies search_path", async () => {
      const password = process.env.NOVO_LOCAL_DB_PASSWORD;
      const schema = "public";
      const url = `postgresql://novo:${encodeURIComponent(password)}@127.0.0.1:55432/novo`;
      const client = createDatabaseClient(
        { DATABASE_URL: url, NOVO_DB_SCHEMA: schema },
        { max: 1, connectTimeout: 3 },
      );
      try {
        const [row] =
          await client`SELECT 1 AS ok, current_schema() AS schema_name`;
        expect(row.ok).toBe(1);
        expect(row.schema_name).toBe(schema);
      } finally {
        await client.end({ timeout: 2 });
      }
    });
  },
);
