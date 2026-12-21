import postgres, { type Sql } from "postgres";

export type PublicLinkMetadata = {
  merchantName: string;
  title: string;
  hasLockedDelivery?: boolean;
  deliveryPreview?: string;
};

export type UnlockedDelivery = {
  url: string;
  note?: string;
  preview?: string;
};

export type OwnerLinkRecord = PublicLinkMetadata & {
  network: string;
  contractId: string;
  onChainId: bigint;
  recipientLabels: Record<string, string>;
  createdAt: Date;
};

export type SaveLinkMetadataInput = {
  network: string;
  contractId: string;
  onChainId: bigint;
  ownerId: string;
  merchantName: string;
  title: string;
  recipientLabels: Record<string, string>;
  deliveryPreview?: string;
  deliveryUrl?: string;
  deliveryNote?: string;
};

export type PaymentAttemptStatus = "pending" | "confirmed" | "failed";

export type PaymentAttemptRecord = {
  network: string;
  contractId: string;
  onChainId: bigint;
  txHash: string;
  payer: string;
  authorizedPrice: string;
  status: PaymentAttemptStatus;
  ledger?: bigint;
  createdAt: Date;
  updatedAt: Date;
};

export type RecordPendingAttemptInput = {
  network: string;
  contractId: string;
  onChainId: bigint;
  txHash: string;
  payer: string;
  authorizedPrice: string;
};

export type DirectCheckoutStore = {
  saveLinkMetadata(input: SaveLinkMetadataInput): Promise<OwnerLinkRecord>;
  getPublicLink(
    network: string,
    contractId: string,
    onChainId: bigint,
  ): Promise<PublicLinkMetadata | undefined>;
  getUnlockedDelivery(
    network: string,
    contractId: string,
    onChainId: bigint,
  ): Promise<UnlockedDelivery | undefined>;
  listOwnerLinks(
    ownerId: string,
    network: string,
    contractId: string,
  ): Promise<OwnerLinkRecord[]>;
  recordPendingAttempt(
    input: RecordPendingAttemptInput,
  ): Promise<PaymentAttemptRecord>;
  resolveAttempt(
    network: string,
    txHash: string,
    status: "confirmed" | "failed",
    ledger?: bigint,
  ): Promise<PaymentAttemptRecord | undefined>;
  getLatestAttempt(
    network: string,
    contractId: string,
    onChainId: bigint,
    payer: string,
  ): Promise<PaymentAttemptRecord | undefined>;
  getAttemptByHash(
    network: string,
    txHash: string,
  ): Promise<PaymentAttemptRecord | undefined>;
  listPendingAttempts(
    network: string,
    contractId: string,
  ): Promise<PaymentAttemptRecord[]>;
  getConfirmedAttemptTxHash(
    network: string,
    contractId: string,
    onChainId: bigint,
  ): Promise<string | undefined>;
};

type RawAttemptRow = {
  network: string;
  contract_id: string;
  on_chain_id: string | number | bigint;
  tx_hash: string;
  payer: string;
  authorized_price: string;
  status: PaymentAttemptStatus;
  ledger: string | number | bigint | null;
  created_at: Date | string;
  updated_at: Date | string;
};

type RawOwnerLinkRow = {
  network: string;
  contract_id: string;
  on_chain_id: string | number | bigint;
  merchant_name: string;
  title: string;
  recipient_labels: Record<string, string> | string;
  delivery_preview: string | null;
  has_locked_delivery: boolean;
  created_at: Date | string;
};

function normalizeHttpsUrl(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 2048) {
    throw new Error("Deliverable URL exceeds 2048 characters");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Deliverable URL must be a valid https:// URL");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Deliverable URL must use https://");
  }
  return trimmed;
}

function normalizeOptionalText(
  raw: string | undefined,
  maxLen: number,
  label: string,
): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLen) {
    throw new Error(`${label} exceeds ${maxLen} characters`);
  }
  return trimmed;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toLabels(
  value: Record<string, string> | string,
): Record<string, string> {
  if (typeof value === "string") {
    return JSON.parse(value) as Record<string, string>;
  }
  return value;
}

function mapOwnerLink(row: RawOwnerLinkRow): OwnerLinkRecord {
  const out: OwnerLinkRecord = {
    network: row.network,
    contractId: row.contract_id,
    onChainId: BigInt(row.on_chain_id),
    merchantName: row.merchant_name,
    title: row.title,
    recipientLabels: toLabels(row.recipient_labels),
    createdAt: toDate(row.created_at),
  };
  if (row.has_locked_delivery) {
    out.hasLockedDelivery = true;
    if (row.delivery_preview) out.deliveryPreview = row.delivery_preview;
  }
  return out;
}

function mapAttempt(row: RawAttemptRow): PaymentAttemptRecord {
  const base: PaymentAttemptRecord = {
    network: row.network,
    contractId: row.contract_id,
    onChainId: BigInt(row.on_chain_id),
    txHash: row.tx_hash,
    payer: row.payer,
    authorizedPrice: row.authorized_price,
    status: row.status,
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
  if (row.ledger !== null) {
    base.ledger = BigInt(row.ledger);
  }
  return base;
}

function isPgError(error: unknown, code: string, constraint?: string): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as {
    code?: unknown;
    constraint_name?: unknown;
    constraint?: unknown;
    cause?: unknown;
  };
  if (record.code === code) {
    if (!constraint) return true;
    return (
      record.constraint_name === constraint || record.constraint === constraint
    );
  }
  return record.cause ? isPgError(record.cause, code, constraint) : false;
}

export function localDirectCheckoutStore(
  password: string,
  schema = "public",
): DirectCheckoutStore {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema))
    throw new Error("Invalid workspace schema");
  return directCheckoutStore(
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

export function directCheckoutStore(client: Sql): DirectCheckoutStore {
  return {
    async saveLinkMetadata(input) {
      const deliveryUrl = normalizeHttpsUrl(input.deliveryUrl);
      const deliveryPreview = deliveryUrl
        ? normalizeOptionalText(input.deliveryPreview, 280, "Delivery preview")
        : undefined;
      const deliveryNote = deliveryUrl
        ? normalizeOptionalText(input.deliveryNote, 280, "Delivery note")
        : undefined;
      const [row] = await client<RawOwnerLinkRow[]>`
        INSERT INTO direct_links (
          network,
          contract_id,
          on_chain_id,
          owner_id,
          merchant_name,
          title,
          recipient_labels,
          delivery_preview,
          delivery_url,
          delivery_note
        )
        VALUES (
          ${input.network},
          ${input.contractId},
          ${input.onChainId.toString()}::bigint,
          ${input.ownerId}::uuid,
          ${input.merchantName},
          ${input.title},
          ${JSON.stringify(input.recipientLabels)}::jsonb,
          ${deliveryPreview ?? null},
          ${deliveryUrl ?? null},
          ${deliveryNote ?? null}
        )
        RETURNING
          network,
          contract_id,
          on_chain_id,
          merchant_name,
          title,
          recipient_labels,
          delivery_preview,
          (delivery_url IS NOT NULL) AS has_locked_delivery,
          created_at
      `;
      if (!row) throw new Error("Failed to save direct link metadata");
      return mapOwnerLink(row);
    },

    async getPublicLink(network, contractId, onChainId) {
      // Public checkout never reads owner_id, recipient_labels, delivery_url, or delivery_note (ADR-0014).
      const [row] = await client<
        {
          merchant_name: string;
          title: string;
          delivery_preview: string | null;
          has_locked_delivery: boolean;
        }[]
      >`
        SELECT
          merchant_name,
          title,
          delivery_preview,
          (delivery_url IS NOT NULL) AS has_locked_delivery
        FROM direct_links
        WHERE network = ${network}
          AND contract_id = ${contractId}
          AND on_chain_id = ${onChainId.toString()}::bigint
      `;
      if (!row) return undefined;
      const out: PublicLinkMetadata = {
        merchantName: row.merchant_name,
        title: row.title,
      };
      if (row.has_locked_delivery) {
        out.hasLockedDelivery = true;
        if (row.delivery_preview) out.deliveryPreview = row.delivery_preview;
      }
      return out;
    },

    async getUnlockedDelivery(network, contractId, onChainId) {
      const [row] = await client<
        {
          delivery_url: string;
          delivery_note: string | null;
          delivery_preview: string | null;
        }[]
      >`
        SELECT delivery_url, delivery_note, delivery_preview
        FROM direct_links
        WHERE network = ${network}
          AND contract_id = ${contractId}
          AND on_chain_id = ${onChainId.toString()}::bigint
          AND delivery_url IS NOT NULL
      `;
      if (!row) return undefined;
      const out: UnlockedDelivery = { url: row.delivery_url };
      if (row.delivery_note) out.note = row.delivery_note;
      if (row.delivery_preview) out.preview = row.delivery_preview;
      return out;
    },

    async listOwnerLinks(ownerId, network, contractId) {
      const rows = await client<RawOwnerLinkRow[]>`
        SELECT
          network,
          contract_id,
          on_chain_id,
          merchant_name,
          title,
          recipient_labels,
          delivery_preview,
          (delivery_url IS NOT NULL) AS has_locked_delivery,
          created_at
        FROM direct_links
        WHERE owner_id = ${ownerId}::uuid
          AND network = ${network}
          AND contract_id = ${contractId}
        ORDER BY on_chain_id DESC
      `;
      return rows.map(mapOwnerLink);
    },

    async recordPendingAttempt(input) {
      return client.begin(async (sql) => {
        const [existing] = await sql<RawAttemptRow[]>`
          SELECT
            network,
            contract_id,
            on_chain_id,
            tx_hash,
            payer,
            authorized_price,
            status,
            ledger,
            created_at,
            updated_at
          FROM payment_attempts
          WHERE network = ${input.network}
            AND tx_hash = ${input.txHash}
        `;
        if (existing) return mapAttempt(existing);
        try {
          const [inserted] = await sql<RawAttemptRow[]>`
            INSERT INTO payment_attempts (
              network,
              contract_id,
              on_chain_id,
              tx_hash,
              payer,
              authorized_price,
              status
            )
            VALUES (
              ${input.network},
              ${input.contractId},
              ${input.onChainId.toString()}::bigint,
              ${input.txHash},
              ${input.payer},
              ${input.authorizedPrice},
              'pending'
            )
            RETURNING
              network,
              contract_id,
              on_chain_id,
              tx_hash,
              payer,
              authorized_price,
              status,
              ledger,
              created_at,
              updated_at
          `;
          if (!inserted) throw new Error("Failed to record payment attempt");
          return mapAttempt(inserted);
        } catch (error) {
          if (isPgError(error, "23505", "payment_attempts_one_pending")) {
            throw new Error("Payment attempt already pending");
          }
          throw error;
        }
      });
    },

    async resolveAttempt(network, txHash, status, ledger) {
      const [row] =
        ledger === undefined
          ? await client<RawAttemptRow[]>`
              UPDATE payment_attempts
              SET status = ${status},
                  updated_at = clock_timestamp()
              WHERE network = ${network}
                AND tx_hash = ${txHash}
                AND status = 'pending'
              RETURNING
                network,
                contract_id,
                on_chain_id,
                tx_hash,
                payer,
                authorized_price,
                status,
                ledger,
                created_at,
                updated_at
            `
          : await client<RawAttemptRow[]>`
              UPDATE payment_attempts
              SET status = ${status},
                  ledger = ${ledger.toString()}::bigint,
                  updated_at = clock_timestamp()
              WHERE network = ${network}
                AND tx_hash = ${txHash}
                AND status = 'pending'
              RETURNING
                network,
                contract_id,
                on_chain_id,
                tx_hash,
                payer,
                authorized_price,
                status,
                ledger,
                created_at,
                updated_at
            `;
      return row ? mapAttempt(row) : undefined;
    },

    async getLatestAttempt(network, contractId, onChainId, payer) {
      const [row] = await client<RawAttemptRow[]>`
        SELECT
          network,
          contract_id,
          on_chain_id,
          tx_hash,
          payer,
          authorized_price,
          status,
          ledger,
          created_at,
          updated_at
        FROM payment_attempts
        WHERE network = ${network}
          AND contract_id = ${contractId}
          AND on_chain_id = ${onChainId.toString()}::bigint
          AND payer = ${payer}
        ORDER BY created_at DESC
        LIMIT 1
      `;
      return row ? mapAttempt(row) : undefined;
    },

    async getAttemptByHash(network, txHash) {
      const [row] = await client<RawAttemptRow[]>`
        SELECT
          network,
          contract_id,
          on_chain_id,
          tx_hash,
          payer,
          authorized_price,
          status,
          ledger,
          created_at,
          updated_at
        FROM payment_attempts
        WHERE network = ${network}
          AND tx_hash = ${txHash}
      `;
      return row ? mapAttempt(row) : undefined;
    },

    async listPendingAttempts(network, contractId) {
      const rows = await client<RawAttemptRow[]>`
        SELECT
          network,
          contract_id,
          on_chain_id,
          tx_hash,
          payer,
          authorized_price,
          status,
          ledger,
          created_at,
          updated_at
        FROM payment_attempts
        WHERE network = ${network}
          AND contract_id = ${contractId}
          AND status = 'pending'
        ORDER BY created_at ASC
        LIMIT 100
      `;
      return rows.map(mapAttempt);
    },

    async getConfirmedAttemptTxHash(network, contractId, onChainId) {
      const [row] = await client<{ tx_hash: string }[]>`
        SELECT tx_hash
        FROM payment_attempts
        WHERE network = ${network}
          AND contract_id = ${contractId}
          AND on_chain_id = ${onChainId.toString()}::bigint
          AND status = 'confirmed'
        ORDER BY updated_at DESC
        LIMIT 1
      `;
      return row?.tx_hash;
    },
  };
}
