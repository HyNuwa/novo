import postgres, { type Sql } from "postgres";

const SCHEMA_RE = /^[a-z][a-z0-9_]{0,62}$/;
const DEFAULT_MAX = 4;
const DEFAULT_IDLE_TIMEOUT = 20;
const DEFAULT_CONNECT_TIMEOUT = 5;

export type DatabaseSslMode = "require" | "prefer" | "disable";

export type DatabaseClientOptions = {
  schema?: string;
  max?: number;
  idleTimeout?: number;
  connectTimeout?: number;
  statementTimeoutMs?: number;
};

type BaseDatabaseConfig = {
  schema: string;
  pgOptions: string;
  max: number;
  idleTimeout: number;
  connectTimeout: number;
};

export type DatabaseConfig =
  | (BaseDatabaseConfig & {
      kind: "url";
      url: string;
      ssl?: "require" | "prefer" | false;
    })
  | (BaseDatabaseConfig & {
      kind: "local";
      host: "127.0.0.1";
      port: 55432;
      database: "novo";
      username: "novo";
      password: string;
    });

function parseSslMode(
  raw: string | undefined,
): "require" | "prefer" | false | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  if (value === "require") return "require";
  if (value === "prefer") return "prefer";
  if (value === "disable") return false;
  throw new Error("Invalid NOVO_DB_SSL value");
}

function assertPositiveInt(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Invalid ${label}`);
  }
  return value;
}

export function parseDatabaseConfig(
  env: Readonly<Record<string, string | undefined>>,
  options?: DatabaseClientOptions,
): DatabaseConfig {
  const schema = options?.schema ?? (env.NOVO_DB_SCHEMA?.trim() || "public");
  if (!SCHEMA_RE.test(schema)) {
    throw new Error("Invalid workspace schema");
  }

  const max = assertPositiveInt(options?.max ?? DEFAULT_MAX, "max");
  const idleTimeout = assertPositiveInt(
    options?.idleTimeout ?? DEFAULT_IDLE_TIMEOUT,
    "idleTimeout",
  );
  const connectTimeout = assertPositiveInt(
    options?.connectTimeout ?? DEFAULT_CONNECT_TIMEOUT,
    "connectTimeout",
  );
  const statementTimeoutMs =
    options?.statementTimeoutMs !== undefined
      ? assertPositiveInt(options.statementTimeoutMs, "statementTimeoutMs")
      : undefined;

  const pgOptions =
    "-c search_path=" +
    schema +
    (statementTimeoutMs !== undefined
      ? " -c statement_timeout=" + statementTimeoutMs
      : "");

  const ssl = parseSslMode(env.NOVO_DB_SSL);
  const databaseUrl = env.DATABASE_URL?.trim();

  if (databaseUrl) {
    let parsed: URL;
    try {
      parsed = new URL(databaseUrl);
    } catch {
      throw new Error("Invalid DATABASE_URL");
    }
    if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
      throw new Error("Invalid DATABASE_URL protocol");
    }
    return {
      kind: "url",
      url: databaseUrl,
      schema,
      pgOptions,
      max,
      idleTimeout,
      connectTimeout,
      ...(ssl !== undefined ? { ssl } : {}),
    };
  }

  if (env.NOVO_LOCAL_DB_PASSWORD) {
    return {
      kind: "local",
      host: "127.0.0.1",
      port: 55432,
      database: "novo",
      username: "novo",
      password: env.NOVO_LOCAL_DB_PASSWORD,
      schema,
      pgOptions,
      max,
      idleTimeout,
      connectTimeout,
    };
  }

  throw new Error("Set DATABASE_URL or NOVO_LOCAL_DB_PASSWORD for PostgreSQL");
}

export function createDatabaseClient(
  env: Readonly<Record<string, string | undefined>>,
  options?: DatabaseClientOptions,
): Sql {
  const config = parseDatabaseConfig(env, options);
  if (config.kind === "url") {
    return postgres(config.url, {
      connection: { options: config.pgOptions },
      max: config.max,
      idle_timeout: config.idleTimeout,
      connect_timeout: config.connectTimeout,
      ...(config.ssl !== undefined ? { ssl: config.ssl } : {}),
    });
  }
  return postgres({
    host: config.host,
    port: config.port,
    database: config.database,
    username: config.username,
    password: config.password,
    connection: { options: config.pgOptions },
    max: config.max,
    idle_timeout: config.idleTimeout,
    connect_timeout: config.connectTimeout,
  });
}
