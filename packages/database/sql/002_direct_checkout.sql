CREATE TABLE direct_links (
  network text NOT NULL,
  contract_id text NOT NULL,
  on_chain_id bigint NOT NULL,
  owner_id uuid NOT NULL REFERENCES workspace_accounts(id),
  merchant_name text NOT NULL,
  title text NOT NULL,
  recipient_labels jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (network, contract_id, on_chain_id)
);

CREATE INDEX direct_links_owner ON direct_links (owner_id, created_at DESC);

CREATE TABLE payment_attempts (
  network text NOT NULL,
  contract_id text NOT NULL,
  on_chain_id bigint NOT NULL,
  tx_hash text NOT NULL,
  payer text NOT NULL,
  authorized_price text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'failed')),
  ledger bigint,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (network, tx_hash)
);

CREATE UNIQUE INDEX payment_attempts_one_pending
  ON payment_attempts (network, contract_id, on_chain_id, payer)
  WHERE status = 'pending';

CREATE INDEX payment_attempts_lookup
  ON payment_attempts (network, contract_id, on_chain_id, payer, created_at DESC);
