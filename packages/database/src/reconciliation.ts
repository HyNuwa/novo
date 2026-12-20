import postgres, { type Sql } from "postgres";

export type SettlementProjectionStatus =
  "open" | "cancelled" | "expired" | "paid";

export type NotificationKind =
  "direct_paid" | "direct_cancelled" | "direct_expired" | "retention_gap";

export type VerifiedCreditInput = {
  position: number;
  recipient: string;
  bps: number;
  amount: string;
};

export type ApplyVerifiedSettlementInput = {
  network: string;
  contractId: string;
  onChainId: bigint;
  status: SettlementProjectionStatus;
  creator: string;
  asset: string;
  basePrice: string;
  expiresAt: bigint;
  verifiedLedger: bigint;
  payer?: string;
  paidPrice?: string;
  paidAt?: bigint;
  txHash?: string;
  credits: VerifiedCreditInput[];
};

export type ReconciliationCursor = {
  network: string;
  contractId: string;
  lastVerifiedLedger: bigint;
  lastScannedId: bigint;
  retentionGap: boolean;
  gapReason?: string;
  updatedAt: Date;
};

export type WorkspaceNotification = {
  id: bigint;
  network: string;
  contractId: string;
  onChainId: bigint;
  recipientAddress: string;
  eventKey: string;
  kind: NotificationKind;
  payload: Record<string, unknown>;
  deliveredAt?: Date;
  readAt?: Date;
  createdAt: Date;
};

export type DashboardCreditView = {
  position: number;
  recipient: string;
  bps: number;
  amount: string;
  label?: string;
};

export type DashboardActivityItem = {
  onChainId: bigint;
  status: SettlementProjectionStatus;
  role: "owner" | "collaborator";
  asset: string;
  merchantName: string | null;
  title: string | null;
  grossPrice: string;
  ownCredit: string;
  ownBps?: number;
  expiresAt: bigint;
  verifiedLedger: bigint;
  paidAt?: bigint;
  txHash?: string;
  allCredits?: DashboardCreditView[];
};

export type DashboardSummary = {
  cursor?: ReconciliationCursor;
  totals: {
    personalReceived: string;
    teamGrossManaged: string;
    escrowHeld: "0";
    novoFees: "0";
  };
  items: DashboardActivityItem[];
};

export type ReconciliationStore = {
  applyVerifiedSettlement(
    input: ApplyVerifiedSettlementInput,
    hooks?: { beforeOutbox?: () => Promise<void> },
  ): Promise<{
    transitioned: boolean;
    status: SettlementProjectionStatus;
    notificationsCreated: number;
  }>;
  updateCursor(input: {
    network: string;
    contractId: string;
    lastVerifiedLedger: bigint;
    lastScannedId: bigint;
    retentionGap: boolean;
    gapReason?: string;
  }): Promise<ReconciliationCursor>;
  getCursor(
    network: string,
    contractId: string,
  ): Promise<ReconciliationCursor | undefined>;
  recordRetentionGapNotice(input: {
    network: string;
    contractId: string;
    recipientAddress: string;
    eventKey: string;
    reason: string;
  }): Promise<boolean>;
  getDashboardSummary(input: {
    network: string;
    contractId: string;
    viewerAddress: string;
    viewerOwnerId: string;
    status?: SettlementProjectionStatus | "all";
  }): Promise<DashboardSummary>;
  listNotifications(
    network: string,
    recipientAddress: string,
  ): Promise<WorkspaceNotification[]>;
  markNotificationRead(
    network: string,
    recipientAddress: string,
    id: bigint,
  ): Promise<boolean>;
  deliverPendingNotifications(
    network: string,
    deliver: (notification: WorkspaceNotification) => Promise<void>,
  ): Promise<number>;
};

type RawCursorRow = {
  network: string;
  contract_id: string;
  last_verified_ledger: string | number | bigint;
  last_scanned_id: string | number | bigint;
  retention_gap: boolean;
  gap_reason: string | null;
  updated_at: Date | string;
};

type RawSettlementRow = {
  network: string;
  contract_id: string;
  on_chain_id: string | number | bigint;
  status: SettlementProjectionStatus;
  creator: string;
  asset: string;
  base_price: string;
  expires_at: string | number | bigint;
  payer: string | null;
  paid_price: string | null;
  paid_at: string | number | bigint | null;
  verified_ledger: string | number | bigint;
  tx_hash: string | null;
};

type RawCreditRow = {
  on_chain_id: string | number | bigint;
  position: number;
  recipient: string;
  bps: number;
  amount: string;
};

type RawLinkMetaRow = {
  on_chain_id: string | number | bigint;
  owner_id: string;
  merchant_name: string;
  title: string;
  recipient_labels: Record<string, string> | string;
};

type RawNotificationRow = {
  id: string | number | bigint;
  network: string;
  contract_id: string;
  on_chain_id: string | number | bigint;
  recipient_address: string;
  event_key: string;
  kind: NotificationKind;
  payload: Record<string, unknown> | string;
  delivered_at: Date | string | null;
  read_at: Date | string | null;
  created_at: Date | string;
};

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toRecord(
  value: Record<string, unknown> | string,
): Record<string, unknown> {
  if (typeof value === "string") {
    return JSON.parse(value) as Record<string, unknown>;
  }
  return value;
}

function mapCursor(row: RawCursorRow): ReconciliationCursor {
  const cursor: ReconciliationCursor = {
    network: row.network,
    contractId: row.contract_id,
    lastVerifiedLedger: BigInt(row.last_verified_ledger),
    lastScannedId: BigInt(row.last_scanned_id),
    retentionGap: row.retention_gap,
    updatedAt: toDate(row.updated_at),
  };
  if (row.gap_reason !== null) {
    cursor.gapReason = row.gap_reason;
  }
  return cursor;
}

function mapNotification(row: RawNotificationRow): WorkspaceNotification {
  const notice: WorkspaceNotification = {
    id: BigInt(row.id),
    network: row.network,
    contractId: row.contract_id,
    onChainId: BigInt(row.on_chain_id),
    recipientAddress: row.recipient_address,
    eventKey: row.event_key,
    kind: row.kind,
    payload: toRecord(row.payload),
    createdAt: toDate(row.created_at),
  };
  if (row.delivered_at !== null) {
    notice.deliveredAt = toDate(row.delivered_at);
  }
  if (row.read_at !== null) {
    notice.readAt = toDate(row.read_at);
  }
  return notice;
}

export function localReconciliationStore(
  password: string,
  schema = "public",
): ReconciliationStore {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(schema)) {
    throw new Error("Invalid workspace schema");
  }
  return reconciliationStore(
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

export function reconciliationStore(client: Sql): ReconciliationStore {
  return {
    async applyVerifiedSettlement(input, hooks) {
      return client.begin(async (sql) => {
        // Scope advisory lock by current_schema() so isolated test schemas never contend.
        await sql`
          SELECT pg_advisory_xact_lock(
            hashtext(current_schema() || ':' || ${input.network} || ':' || ${input.contractId}),
            hashtext(${input.onChainId.toString()})
          )
        `;
        const [existing] = await sql<RawSettlementRow[]>`
          SELECT
            network,
            contract_id,
            on_chain_id,
            status,
            creator,
            asset,
            base_price,
            expires_at,
            payer,
            paid_price,
            paid_at,
            verified_ledger,
            tx_hash
          FROM verified_settlements
          WHERE network = ${input.network}
            AND contract_id = ${input.contractId}
            AND on_chain_id = ${input.onChainId.toString()}::bigint
        `;

        // Paid finality guard: never downgrade a paid link on late expiry/replays.
        if (existing?.status === "paid") {
          const nextLedger =
            input.verifiedLedger > BigInt(existing.verified_ledger)
              ? input.verifiedLedger
              : BigInt(existing.verified_ledger);
          const nextTxHash = existing.tx_hash ?? input.txHash ?? null;
          if (
            nextLedger !== BigInt(existing.verified_ledger) ||
            nextTxHash !== existing.tx_hash
          ) {
            await sql`
              UPDATE verified_settlements
              SET verified_ledger = ${nextLedger.toString()}::bigint,
                  tx_hash = ${nextTxHash},
                  updated_at = clock_timestamp()
              WHERE network = ${input.network}
                AND contract_id = ${input.contractId}
                AND on_chain_id = ${input.onChainId.toString()}::bigint
            `;
          }
          return {
            transitioned: false,
            status: "paid" as const,
            notificationsCreated: 0,
          };
        }

        const prevStatus = existing?.status;
        const transitioned = prevStatus !== input.status;

        if (!existing) {
          await sql`
            INSERT INTO verified_settlements (
              network,
              contract_id,
              on_chain_id,
              status,
              creator,
              asset,
              base_price,
              expires_at,
              payer,
              paid_price,
              paid_at,
              verified_ledger,
              tx_hash
            )
            VALUES (
              ${input.network},
              ${input.contractId},
              ${input.onChainId.toString()}::bigint,
              ${input.status},
              ${input.creator},
              ${input.asset},
              ${input.basePrice},
              ${input.expiresAt.toString()}::bigint,
              ${input.payer ?? null},
              ${input.paidPrice ?? null},
              ${input.paidAt !== undefined ? input.paidAt.toString() : null}::bigint,
              ${input.verifiedLedger.toString()}::bigint,
              ${input.txHash ?? null}
            )
          `;
        } else {
          const nextLedger =
            input.verifiedLedger > BigInt(existing.verified_ledger)
              ? input.verifiedLedger
              : BigInt(existing.verified_ledger);
          await sql`
            UPDATE verified_settlements
            SET status = ${input.status},
                payer = ${input.payer ?? existing.payer},
                paid_price = ${input.paidPrice ?? existing.paid_price},
                paid_at = ${
                  input.paidAt !== undefined
                    ? input.paidAt.toString()
                    : existing.paid_at !== null
                      ? String(existing.paid_at)
                      : null
                }::bigint,
                verified_ledger = ${nextLedger.toString()}::bigint,
                tx_hash = ${input.txHash ?? existing.tx_hash},
                updated_at = clock_timestamp()
            WHERE network = ${input.network}
              AND contract_id = ${input.contractId}
              AND on_chain_id = ${input.onChainId.toString()}::bigint
          `;
        }

        if (transitioned || !existing) {
          await sql`
            DELETE FROM verified_credits
            WHERE network = ${input.network}
              AND contract_id = ${input.contractId}
              AND on_chain_id = ${input.onChainId.toString()}::bigint
          `;
          for (const credit of input.credits) {
            await sql`
              INSERT INTO verified_credits (
                network,
                contract_id,
                on_chain_id,
                position,
                recipient,
                bps,
                amount
              )
              VALUES (
                ${input.network},
                ${input.contractId},
                ${input.onChainId.toString()}::bigint,
                ${credit.position},
                ${credit.recipient},
                ${credit.bps},
                ${credit.amount}
              )
            `;
          }
        }

        if (hooks?.beforeOutbox) {
          await hooks.beforeOutbox();
        }

        let notificationsCreated = 0;
        if (transitioned && input.status !== "open") {
          const idStr = input.onChainId.toString();
          if (input.status === "paid") {
            const eventKey = `direct:paid:${idStr}`;
            const recipientsSeen = new Set<string>();
            for (const credit of input.credits) {
              recipientsSeen.add(credit.recipient);
              const payload: Record<string, unknown> = {
                linkId: idStr,
                grossPrice: input.paidPrice ?? input.basePrice,
                ownCredit: credit.amount,
                ownBps: credit.bps,
                asset: input.asset,
                ...(input.paidAt !== undefined
                  ? { paidAt: input.paidAt.toString() }
                  : {}),
                ...(input.txHash !== undefined ? { txHash: input.txHash } : {}),
              };
              const inserted = await sql`
                INSERT INTO workspace_notifications (
                  network,
                  contract_id,
                  on_chain_id,
                  recipient_address,
                  event_key,
                  kind,
                  payload
                )
                VALUES (
                  ${input.network},
                  ${input.contractId},
                  ${idStr}::bigint,
                  ${credit.recipient},
                  ${eventKey},
                  'direct_paid',
                  ${JSON.stringify(payload)}::jsonb
                )
                ON CONFLICT (network, contract_id, event_key, recipient_address)
                DO NOTHING
                RETURNING id
              `;
              notificationsCreated += inserted.length;
            }
            if (!recipientsSeen.has(input.creator)) {
              const payload: Record<string, unknown> = {
                linkId: idStr,
                grossPrice: input.paidPrice ?? input.basePrice,
                ownCredit: "0",
                asset: input.asset,
                ...(input.paidAt !== undefined
                  ? { paidAt: input.paidAt.toString() }
                  : {}),
                ...(input.txHash !== undefined ? { txHash: input.txHash } : {}),
              };
              const inserted = await sql`
                INSERT INTO workspace_notifications (
                  network,
                  contract_id,
                  on_chain_id,
                  recipient_address,
                  event_key,
                  kind,
                  payload
                )
                VALUES (
                  ${input.network},
                  ${input.contractId},
                  ${idStr}::bigint,
                  ${input.creator},
                  ${eventKey},
                  'direct_paid',
                  ${JSON.stringify(payload)}::jsonb
                )
                ON CONFLICT (network, contract_id, event_key, recipient_address)
                DO NOTHING
                RETURNING id
              `;
              notificationsCreated += inserted.length;
            }
          } else {
            const kind: NotificationKind =
              input.status === "cancelled"
                ? "direct_cancelled"
                : "direct_expired";
            const eventKey = `direct:${input.status}:${idStr}`;
            const payload = {
              linkId: idStr,
              asset: input.asset,
              basePrice: input.basePrice,
            };
            const inserted = await sql`
              INSERT INTO workspace_notifications (
                network,
                contract_id,
                on_chain_id,
                recipient_address,
                event_key,
                kind,
                payload
              )
              VALUES (
                ${input.network},
                ${input.contractId},
                ${idStr}::bigint,
                ${input.creator},
                ${eventKey},
                ${kind},
                ${JSON.stringify(payload)}::jsonb
              )
              ON CONFLICT (network, contract_id, event_key, recipient_address)
              DO NOTHING
              RETURNING id
            `;
            notificationsCreated += inserted.length;
          }
        }

        return {
          transitioned,
          status: input.status,
          notificationsCreated,
        };
      });
    },

    async updateCursor(input) {
      const [row] = await client<RawCursorRow[]>`
        INSERT INTO reconciliation_cursors (
          network,
          contract_id,
          last_verified_ledger,
          last_scanned_id,
          retention_gap,
          gap_reason
        )
        VALUES (
          ${input.network},
          ${input.contractId},
          ${input.lastVerifiedLedger.toString()}::bigint,
          ${input.lastScannedId.toString()}::bigint,
          ${input.retentionGap},
          ${input.gapReason ?? null}
        )
        ON CONFLICT (network, contract_id) DO UPDATE SET
          last_verified_ledger = GREATEST(
            reconciliation_cursors.last_verified_ledger,
            EXCLUDED.last_verified_ledger
          ),
          last_scanned_id = GREATEST(
            reconciliation_cursors.last_scanned_id,
            EXCLUDED.last_scanned_id
          ),
          retention_gap = EXCLUDED.retention_gap,
          gap_reason = EXCLUDED.gap_reason,
          updated_at = clock_timestamp()
        RETURNING
          network,
          contract_id,
          last_verified_ledger,
          last_scanned_id,
          retention_gap,
          gap_reason,
          updated_at
      `;
      if (!row) throw new Error("Failed to update reconciliation cursor");
      return mapCursor(row);
    },

    async getCursor(network, contractId) {
      const [row] = await client<RawCursorRow[]>`
        SELECT
          network,
          contract_id,
          last_verified_ledger,
          last_scanned_id,
          retention_gap,
          gap_reason,
          updated_at
        FROM reconciliation_cursors
        WHERE network = ${network}
          AND contract_id = ${contractId}
      `;
      return row ? mapCursor(row) : undefined;
    },

    async recordRetentionGapNotice(input) {
      const inserted = await client`
        INSERT INTO workspace_notifications (
          network,
          contract_id,
          on_chain_id,
          recipient_address,
          event_key,
          kind,
          payload
        )
        VALUES (
          ${input.network},
          ${input.contractId},
          0::bigint,
          ${input.recipientAddress},
          ${input.eventKey},
          'retention_gap',
          ${JSON.stringify({ reason: input.reason })}::jsonb
        )
        ON CONFLICT (network, contract_id, event_key, recipient_address)
        DO NOTHING
        RETURNING id
      `;
      return inserted.length > 0;
    },

    async getDashboardSummary(input) {
      const cursor = await this.getCursor(input.network, input.contractId);
      const rows = await client<RawSettlementRow[]>`
        SELECT
          s.network,
          s.contract_id,
          s.on_chain_id,
          s.status,
          s.creator,
          s.asset,
          s.base_price,
          s.expires_at,
          s.payer,
          s.paid_price,
          s.paid_at,
          s.verified_ledger,
          s.tx_hash
        FROM verified_settlements s
        WHERE s.network = ${input.network}
          AND s.contract_id = ${input.contractId}
          AND (
            s.creator = ${input.viewerAddress}
            OR EXISTS (
              SELECT 1
              FROM verified_credits c
              WHERE c.network = s.network
                AND c.contract_id = s.contract_id
                AND c.on_chain_id = s.on_chain_id
                AND c.recipient = ${input.viewerAddress}
            )
          )
        ORDER BY s.on_chain_id DESC
      `;

      if (rows.length === 0) {
        return {
          ...(cursor ? { cursor } : {}),
          totals: {
            personalReceived: "0",
            teamGrossManaged: "0",
            escrowHeld: "0",
            novoFees: "0",
          },
          items: [],
        };
      }

      const ids = rows.map((r) => BigInt(r.on_chain_id).toString());
      const creditRows = await client<RawCreditRow[]>`
        SELECT on_chain_id, position, recipient, bps, amount
        FROM verified_credits
        WHERE network = ${input.network}
          AND contract_id = ${input.contractId}
          AND on_chain_id = ANY(${ids}::bigint[])
        ORDER BY on_chain_id DESC, position ASC
      `;

      const metaRows = await client<RawLinkMetaRow[]>`
        SELECT on_chain_id, owner_id, merchant_name, title, recipient_labels
        FROM direct_links
        WHERE network = ${input.network}
          AND contract_id = ${input.contractId}
          AND on_chain_id = ANY(${ids}::bigint[])
      `;

      const creditsById = new Map<string, RawCreditRow[]>();
      for (const c of creditRows) {
        const key = BigInt(c.on_chain_id).toString();
        const list = creditsById.get(key) ?? [];
        list.push(c);
        creditsById.set(key, list);
      }

      const metaById = new Map<string, RawLinkMetaRow>();
      for (const m of metaRows) {
        metaById.set(BigInt(m.on_chain_id).toString(), m);
      }

      let personalReceived = 0n;
      let teamGrossManaged = 0n;
      const items: DashboardActivityItem[] = [];

      for (const row of rows) {
        const idBig = BigInt(row.on_chain_id);
        const idKey = idBig.toString();
        const rowCredits = creditsById.get(idKey) ?? [];
        const ownCreditRow = rowCredits.find(
          (c) => c.recipient === input.viewerAddress,
        );
        const isOwner = row.creator === input.viewerAddress;
        const grossPrice = row.paid_price ?? row.base_price;

        // Totals reflect all confirmed paid settlements regardless of status filter.
        if (row.status === "paid") {
          if (ownCreditRow) {
            personalReceived += BigInt(ownCreditRow.amount);
          }
          if (isOwner) {
            teamGrossManaged += BigInt(grossPrice);
          }
        }

        if (
          input.status &&
          input.status !== "all" &&
          row.status !== input.status
        ) {
          continue;
        }

        const meta = metaById.get(idKey);
        const item: DashboardActivityItem = {
          onChainId: idBig,
          status: row.status,
          role: isOwner ? "owner" : "collaborator",
          asset: row.asset,
          merchantName: meta?.merchant_name ?? null,
          title: meta?.title ?? null,
          grossPrice,
          ownCredit: ownCreditRow?.amount ?? "0",
          expiresAt: BigInt(row.expires_at),
          verifiedLedger: BigInt(row.verified_ledger),
        };
        if (ownCreditRow) {
          item.ownBps = ownCreditRow.bps;
        }
        if (row.paid_at !== null) {
          item.paidAt = BigInt(row.paid_at);
        }
        if (row.tx_hash !== null) {
          item.txHash = row.tx_hash;
        }
        // Owner sees full distribution and their own private labels; collaborators never do (ADR-0014).
        if (isOwner) {
          const labels =
            meta && meta.owner_id === input.viewerOwnerId
              ? (toRecord(meta.recipient_labels) as Record<string, string>)
              : {};
          item.allCredits = rowCredits.map((c) => {
            const view: DashboardCreditView = {
              position: c.position,
              recipient: c.recipient,
              bps: c.bps,
              amount: c.amount,
            };
            const label = labels[c.recipient];
            if (label) {
              view.label = label;
            }
            return view;
          });
        }
        items.push(item);
      }

      return {
        ...(cursor ? { cursor } : {}),
        totals: {
          personalReceived: personalReceived.toString(),
          teamGrossManaged: teamGrossManaged.toString(),
          escrowHeld: "0",
          novoFees: "0",
        },
        items,
      };
    },

    async listNotifications(network, recipientAddress) {
      const rows = await client<RawNotificationRow[]>`
        SELECT
          id,
          network,
          contract_id,
          on_chain_id,
          recipient_address,
          event_key,
          kind,
          payload,
          delivered_at,
          read_at,
          created_at
        FROM workspace_notifications
        WHERE network = ${network}
          AND recipient_address = ${recipientAddress}
        ORDER BY created_at DESC, id DESC
      `;
      return rows.map(mapNotification);
    },

    async markNotificationRead(network, recipientAddress, id) {
      const rows = await client`
        UPDATE workspace_notifications
        SET read_at = COALESCE(read_at, clock_timestamp())
        WHERE network = ${network}
          AND recipient_address = ${recipientAddress}
          AND id = ${id.toString()}::bigint
        RETURNING id
      `;
      return rows.length > 0;
    },

    async deliverPendingNotifications(network, deliver) {
      let delivered = 0;
      while (
        await client.begin(async (sql) => {
          const [row] = await sql<RawNotificationRow[]>`
            SELECT
              id,
              network,
              contract_id,
              on_chain_id,
              recipient_address,
              event_key,
              kind,
              payload,
              delivered_at,
              read_at,
              created_at
            FROM workspace_notifications
            WHERE network = ${network}
              AND delivered_at IS NULL
            ORDER BY id ASC
            LIMIT 1
            FOR UPDATE
          `;
          if (!row) return false;
          await deliver(mapNotification(row));
          await sql`
            UPDATE workspace_notifications
            SET delivered_at = clock_timestamp()
            WHERE id = ${String(row.id)}::bigint
          `;
          delivered += 1;
          return true;
        })
      ) {
        continue;
      }
      return delivered;
    },
  };
}
