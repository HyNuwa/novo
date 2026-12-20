import postgres, { type Sql } from "postgres";

const STELLAR_PUB_RE = /^G[A-Z2-7]{55}$/;
const TOTAL_BPS = 10_000;
const MAX_RECIPIENTS = 16;

export type SavedTeamRecipient = {
  address: string;
  bps: number;
  label?: string;
};

export type SavedTeamRecord = {
  id: string;
  network: string;
  name: string;
  recipients: SavedTeamRecipient[];
  archived: boolean;
  createdAt: string;
  updatedAt: string;
};

export type SavedTeamsStore = {
  listActive(network: string, ownerId: string): Promise<SavedTeamRecord[]>;
  getForOwner(
    network: string,
    ownerId: string,
    teamId: string,
  ): Promise<SavedTeamRecord | undefined>;
  create(input: {
    network: string;
    ownerId: string;
    name: string;
    recipients: SavedTeamRecipient[];
  }): Promise<SavedTeamRecord>;
  update(input: {
    network: string;
    ownerId: string;
    teamId: string;
    name: string;
    recipients: SavedTeamRecipient[];
  }): Promise<SavedTeamRecord | undefined>;
  archive(network: string, ownerId: string, teamId: string): Promise<boolean>;
};

type RawSavedTeamRow = {
  id: string;
  network: string;
  name: string;
  recipients: string | SavedTeamRecipient[];
  archived_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

function normalizeRecipients(
  raw: readonly SavedTeamRecipient[],
): SavedTeamRecipient[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_RECIPIENTS) {
    throw new Error("Teams require 1 to 16 recipients");
  }
  const seen = new Set<string>();
  let total = 0;
  const out: SavedTeamRecipient[] = [];
  for (const entry of raw) {
    const address = entry.address.trim();
    if (!STELLAR_PUB_RE.test(address)) {
      throw new Error("Each recipient must be a valid Stellar address");
    }
    if (seen.has(address)) {
      throw new Error("Duplicate recipient addresses are not allowed");
    }
    if (
      !Number.isSafeInteger(entry.bps) ||
      entry.bps < 1 ||
      entry.bps > TOTAL_BPS
    ) {
      throw new Error("Each recipient share must be between 1 and 10000 bps");
    }
    seen.add(address);
    total += entry.bps;
    const item: SavedTeamRecipient = { address, bps: entry.bps };
    const trimmedLabel = entry.label?.trim();
    if (trimmedLabel) {
      if (trimmedLabel.length > 60) {
        throw new Error("Recipient label must be 60 characters or fewer");
      }
      item.label = trimmedLabel;
    }
    out.push(item);
  }
  if (total !== TOTAL_BPS) {
    throw new Error("Recipient shares must add up to 100%");
  }
  return out;
}

function validateTeamInput(
  name: string,
  recipients: readonly SavedTeamRecipient[],
) {
  const trimmedName = name.trim();
  if (!trimmedName || trimmedName.length > 80) {
    throw new Error("Team name must be between 1 and 80 characters");
  }
  return {
    name: trimmedName,
    recipients: normalizeRecipients(recipients),
  };
}

function mapRow(row: RawSavedTeamRow): SavedTeamRecord {
  const parsed =
    typeof row.recipients === "string"
      ? (JSON.parse(row.recipients) as SavedTeamRecipient[])
      : row.recipients;
  const recipients: SavedTeamRecipient[] = parsed.map((entry) => {
    const item: SavedTeamRecipient = {
      address: entry.address,
      bps: entry.bps,
    };
    if (typeof entry.label === "string" && entry.label.trim()) {
      item.label = entry.label.trim();
    }
    return item;
  });
  return {
    id: row.id,
    network: row.network,
    name: row.name,
    recipients,
    archived: row.archived_at !== null,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at),
  };
}

export function localSavedTeamsStore(
  password: string,
  schema = "public",
): SavedTeamsStore {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) {
    throw new Error("Invalid workspace schema");
  }
  return savedTeamsStore(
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

export function savedTeamsStore(client: Sql): SavedTeamsStore {
  return {
    async listActive(network, ownerId) {
      const rows = await client<RawSavedTeamRow[]>`
        SELECT id, network, name, recipients, archived_at, created_at, updated_at
        FROM saved_teams
        WHERE network = ${network}
          AND owner_id = ${ownerId}::uuid
          AND archived_at IS NULL
        ORDER BY updated_at DESC, created_at DESC
      `;
      return rows.map(mapRow);
    },

    async getForOwner(network, ownerId, teamId) {
      const [row] = await client<RawSavedTeamRow[]>`
        SELECT id, network, name, recipients, archived_at, created_at, updated_at
        FROM saved_teams
        WHERE id = ${teamId}::uuid
          AND network = ${network}
          AND owner_id = ${ownerId}::uuid
      `;
      return row ? mapRow(row) : undefined;
    },

    async create(input) {
      const valid = validateTeamInput(input.name, input.recipients);
      const [row] = await client<RawSavedTeamRow[]>`
        INSERT INTO saved_teams (network, owner_id, name, recipients)
        VALUES (
          ${input.network},
          ${input.ownerId}::uuid,
          ${valid.name},
          ${JSON.stringify(valid.recipients)}::jsonb
        )
        RETURNING id, network, name, recipients, archived_at, created_at, updated_at
      `;
      if (!row) throw new Error("Failed to save team");
      return mapRow(row);
    },

    async update(input) {
      const valid = validateTeamInput(input.name, input.recipients);
      const [row] = await client<RawSavedTeamRow[]>`
        UPDATE saved_teams
        SET name = ${valid.name},
            recipients = ${JSON.stringify(valid.recipients)}::jsonb,
            updated_at = clock_timestamp()
        WHERE id = ${input.teamId}::uuid
          AND network = ${input.network}
          AND owner_id = ${input.ownerId}::uuid
          AND archived_at IS NULL
        RETURNING id, network, name, recipients, archived_at, created_at, updated_at
      `;
      return row ? mapRow(row) : undefined;
    },

    async archive(network, ownerId, teamId) {
      const rows = await client<{ id: string }[]>`
        UPDATE saved_teams
        SET archived_at = clock_timestamp(),
            updated_at = clock_timestamp()
        WHERE id = ${teamId}::uuid
          AND network = ${network}
          AND owner_id = ${ownerId}::uuid
          AND archived_at IS NULL
        RETURNING id
      `;
      return rows.length > 0;
    },
  };
}
