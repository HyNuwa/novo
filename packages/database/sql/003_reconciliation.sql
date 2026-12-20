CREATE TABLE reconciliation_cursors (
  network text NOT NULL,
  contract_id text NOT NULL,
  last_verified_ledger bigint NOT NULL,
  last_scanned_id bigint NOT NULL DEFAULT 0,
  retention_gap boolean NOT NULL DEFAULT false,
  gap_reason text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (network, contract_id)
);

CREATE TABLE verified_settlements (
  network text NOT NULL,
  contract_id text NOT NULL,
  on_chain_id bigint NOT NULL,
  status text NOT NULL CHECK (status IN ('open', 'cancelled', 'expired', 'paid')),
  creator text NOT NULL,
  asset text NOT NULL,
  base_price text NOT NULL,
  expires_at bigint NOT NULL,
  payer text,
  paid_price text,
  paid_at bigint,
  verified_ledger bigint NOT NULL,
  tx_hash text,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (network, contract_id, on_chain_id)
);

CREATE INDEX verified_settlements_creator
  ON verified_settlements (network, contract_id, creator, on_chain_id DESC);

CREATE TABLE verified_credits (
  network text NOT NULL,
  contract_id text NOT NULL,
  on_chain_id bigint NOT NULL,
  position integer NOT NULL,
  recipient text NOT NULL,
  bps integer NOT NULL,
  amount text NOT NULL,
  PRIMARY KEY (network, contract_id, on_chain_id, position),
  FOREIGN KEY (network, contract_id, on_chain_id)
    REFERENCES verified_settlements (network, contract_id, on_chain_id)
    ON DELETE CASCADE
);

CREATE INDEX verified_credits_recipient
  ON verified_credits (network, contract_id, recipient);

CREATE TABLE workspace_notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  network text NOT NULL,
  contract_id text NOT NULL,
  on_chain_id bigint NOT NULL,
  recipient_address text NOT NULL,
  event_key text NOT NULL,
  kind text NOT NULL CHECK (
    kind IN ('direct_paid', 'direct_cancelled', 'direct_expired', 'retention_gap')
  ),
  payload jsonb NOT NULL,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (network, contract_id, event_key, recipient_address)
);

CREATE INDEX workspace_notifications_unread
  ON workspace_notifications (network, recipient_address, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX workspace_notifications_pending
  ON workspace_notifications (id)
  WHERE delivered_at IS NULL;
