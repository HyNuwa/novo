import { createDatabaseClient } from "@novo/database";

export function readServerOrigin(
  env: Readonly<Record<string, string | undefined>> = process.env,
): URL {
  const raw = env.NOVO_ORIGIN;
  if (!raw) {
    throw new Error("Missing configuration");
  }
  const url = new URL(raw);
  const local =
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.origin !== raw || (!local && url.protocol !== "https:")) {
    throw new Error("Invalid origin");
  }
  return url;
}

type ServerDb = ReturnType<typeof createDatabaseClient>;

let sharedDb: ServerDb | undefined;

export function getServerDb(): ServerDb {
  sharedDb ??= createDatabaseClient(process.env, {
    max: 8,
    idleTimeout: 20,
    connectTimeout: 5,
  });
  return sharedDb;
}
