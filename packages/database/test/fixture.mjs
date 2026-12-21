import { afterAll, beforeAll } from "vitest";
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import {
  directCheckoutStore,
  protectedEscrowStore,
  reconciliationStore,
  savedTeamsStore,
  workspaceStore,
} from "../src/index";

export function testStore() {
  const password = process.env.NOVO_LOCAL_DB_PASSWORD;
  const schema = "test_" + crypto.randomUUID().replaceAll("-", "");
  const config = {
    host: "127.0.0.1",
    port: 55432,
    database: "novo",
    username: "novo",
    password,
  };
  const admin = postgres({ ...config, max: 1 });
  const pg = postgres({
    ...config,
    connection: { options: "-c search_path=" + schema },
  });
  let created = false;

  beforeAll(async () => {
    await admin`create schema ${admin(schema)}`;
    created = true;
    const [active] = await pg`select current_schema() as name`;
    if (active.name !== schema) throw new Error("Expected isolated schema");
    const ddl = await readFile(
      new URL("../sql/001_identity.sql", import.meta.url),
      "utf8",
    );
    await pg.unsafe(ddl);
    const directDdl = await readFile(
      new URL("../sql/002_direct_checkout.sql", import.meta.url),
      "utf8",
    );
    await pg.unsafe(directDdl);
    const reconDdl = await readFile(
      new URL("../sql/003_reconciliation.sql", import.meta.url),
      "utf8",
    );
    await pg.unsafe(reconDdl);
    const escrowDdl = await readFile(
      new URL("../sql/004_protected_escrow.sql", import.meta.url),
      "utf8",
    );
    await pg.unsafe(escrowDdl);
    const teamsDdl = await readFile(
      new URL("../sql/005_saved_teams.sql", import.meta.url),
      "utf8",
    );
    await pg.unsafe(teamsDdl);
    const deliveryDdl = await readFile(
      new URL("../sql/006_locked_deliverables.sql", import.meta.url),
      "utf8",
    );
    await pg.unsafe(deliveryDdl);
  });
  afterAll(async () => {
    await pg.end();
    if (created) await admin`drop schema ${admin(schema)} cascade`;
    await admin.end();
  });

  return {
    store: workspaceStore(pg),
    direct: directCheckoutStore(pg),
    reconciliation: reconciliationStore(pg),
    escrow: protectedEscrowStore(pg),
    teams: savedTeamsStore(pg),
    pg,
  };
}
