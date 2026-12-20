import { describe, expect, test } from "vitest";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { testStore } from "./fixture.mjs";

const NETWORK = Networks.TESTNET;

describe.skipIf(!process.env.NOVO_LOCAL_DB_PASSWORD)("savedTeamsStore", () => {
  const { pg, teams } = testStore();

  async function seedOwner(address) {
    const [row] = await pg`
        INSERT INTO workspace_accounts (network, address)
        VALUES (${NETWORK}, ${address})
        RETURNING id
      `;
    return row.id;
  }

  test("creates, orders, edits, archives, and isolates teams per owner", async () => {
    const lead = Keypair.random().publicKey();
    const dev = Keypair.random().publicKey();
    const other = Keypair.random().publicKey();

    const ownerA = await seedOwner(lead);
    const ownerB = await seedOwner(other);

    const created = await teams.create({
      network: NETWORK,
      ownerId: ownerA,
      name: "Studio core",
      recipients: [
        { address: lead, bps: 7000, label: "Lead" },
        { address: dev, bps: 3000, label: "Motion" },
      ],
    });

    expect(created.name).toBe("Studio core");
    expect(created.archived).toBe(false);
    expect(created.recipients).toEqual([
      { address: lead, bps: 7000, label: "Lead" },
      { address: dev, bps: 3000, label: "Motion" },
    ]);

    expect(await teams.listActive(NETWORK, ownerA)).toHaveLength(1);
    expect(await teams.listActive(NETWORK, ownerB)).toEqual([]);

    // Cross-account isolation
    expect(
      await teams.getForOwner(NETWORK, ownerB, created.id),
    ).toBeUndefined();
    expect(
      await teams.update({
        network: NETWORK,
        ownerId: ownerB,
        teamId: created.id,
        name: "Hijacked",
        recipients: [{ address: other, bps: 10_000 }],
      }),
    ).toBeUndefined();
    expect(await teams.archive(NETWORK, ownerB, created.id)).toBe(false);

    // Owner edits name, order, and shares
    const updated = await teams.update({
      network: NETWORK,
      ownerId: ownerA,
      teamId: created.id,
      name: "Studio core v2",
      recipients: [
        { address: dev, bps: 4000, label: "Motion" },
        { address: lead, bps: 6000 },
      ],
    });
    expect(updated?.name).toBe("Studio core v2");
    expect(updated?.recipients).toEqual([
      { address: dev, bps: 4000, label: "Motion" },
      { address: lead, bps: 6000 },
    ]);

    // Archive removes from active list and blocks edits
    expect(await teams.archive(NETWORK, ownerA, created.id)).toBe(true);
    expect(await teams.archive(NETWORK, ownerA, created.id)).toBe(false);
    expect(await teams.listActive(NETWORK, ownerA)).toEqual([]);
    expect(
      await teams.update({
        network: NETWORK,
        ownerId: ownerA,
        teamId: created.id,
        name: "Revived",
        recipients: [{ address: lead, bps: 10_000 }],
      }),
    ).toBeUndefined();
  });

  test("rejects invalid team names, duplicates, bad sums, and >16 recipients", async () => {
    const a = Keypair.random().publicKey();
    const b = Keypair.random().publicKey();
    const owner = await seedOwner(a);

    await expect(
      teams.create({
        network: NETWORK,
        ownerId: owner,
        name: "   ",
        recipients: [{ address: a, bps: 10_000 }],
      }),
    ).rejects.toThrow(/name/i);

    await expect(
      teams.create({
        network: NETWORK,
        ownerId: owner,
        name: "Dup",
        recipients: [
          { address: a, bps: 5000 },
          { address: a, bps: 5000 },
        ],
      }),
    ).rejects.toThrow(/duplicate/i);

    await expect(
      teams.create({
        network: NETWORK,
        ownerId: owner,
        name: "Bad sum",
        recipients: [
          { address: a, bps: 7000 },
          { address: b, bps: 2999 },
        ],
      }),
    ).rejects.toThrow(/100%/);

    await expect(
      teams.create({
        network: NETWORK,
        ownerId: owner,
        name: "Too many",
        recipients: Array.from({ length: 17 }, (_, i) => ({
          address: Keypair.random().publicKey(),
          bps: i === 0 ? 9840 : 10,
        })),
      }),
    ).rejects.toThrow(/1 to 16/);
  });
});
