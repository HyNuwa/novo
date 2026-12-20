CREATE TABLE protected_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  network text NOT NULL,
  creator_owner_id uuid NOT NULL REFERENCES workspace_accounts(id),
  creator_address text NOT NULL,
  client_address text NOT NULL,
  resolver_address text NOT NULL,
  admin_address text,
  fee_address text,
  asset text NOT NULL,
  merchant_name text NOT NULL,
  title text NOT NULL,
  principal text NOT NULL,
  fee_bps integer NOT NULL CHECK (fee_bps >= 0 AND fee_bps < 10000),
  funded_amount text NOT NULL DEFAULT '0',
  status text NOT NULL CHECK (
    status IN (
      'draft',
      'accepted',
      'awaiting_funding',
      'active',
      'needs_reconciliation',
      'closed'
    )
  ),
  terms_hash text NOT NULL,
  escrow_contract_id text,
  release_route_id text,
  resolution_route_id text,
  recipient_labels jsonb NOT NULL DEFAULT '{}'::jsonb,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (network, escrow_contract_id)
);

CREATE INDEX protected_agreements_creator
  ON protected_agreements (network, creator_owner_id, created_at DESC);

CREATE INDEX protected_agreements_client
  ON protected_agreements (network, client_address, created_at DESC);

CREATE INDEX protected_agreements_resolver
  ON protected_agreements (network, resolver_address, created_at DESC);

CREATE TABLE protected_milestones (
  agreement_id uuid NOT NULL REFERENCES protected_agreements(id) ON DELETE CASCADE,
  milestone_index integer NOT NULL CHECK (milestone_index >= 0 AND milestone_index < 16),
  title text NOT NULL,
  amount text NOT NULL,
  revision_allowance integer NOT NULL CHECK (revision_allowance >= 0),
  revisions_used integer NOT NULL DEFAULT 0 CHECK (revisions_used >= 0),
  criteria jsonb NOT NULL,
  recipients jsonb NOT NULL,
  status text NOT NULL CHECK (
    status IN (
      'pending',
      'ready',
      'review',
      'changes',
      'approved',
      'released',
      'disputed',
      'resolved'
    )
  ),
  current_version integer NOT NULL DEFAULT 0 CHECK (current_version >= 0),
  review_deadline bigint,
  approved_at timestamptz,
  disputed_by text,
  dispute_reason text,
  disputed_at timestamptz,
  settled_released text NOT NULL DEFAULT '0',
  settled_returned text NOT NULL DEFAULT '0',
  settled_fee text NOT NULL DEFAULT '0',
  settled_credits jsonb,
  settled_tx_hash text,
  settled_ledger bigint,
  evidence_purged_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (agreement_id, milestone_index)
);

CREATE TABLE milestone_submissions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agreement_id uuid NOT NULL,
  milestone_index integer NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  submitted_by text NOT NULL,
  evidence jsonb NOT NULL,
  submitted_at bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (agreement_id, milestone_index, version),
  FOREIGN KEY (agreement_id, milestone_index)
    REFERENCES protected_milestones (agreement_id, milestone_index)
    ON DELETE CASCADE
);

CREATE TABLE milestone_feedback (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agreement_id uuid NOT NULL,
  milestone_index integer NOT NULL,
  target_version integer NOT NULL,
  requested_by text NOT NULL,
  unmet_criteria jsonb NOT NULL,
  reason text NOT NULL,
  requested_at bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (agreement_id, milestone_index, target_version),
  FOREIGN KEY (agreement_id, milestone_index)
    REFERENCES protected_milestones (agreement_id, milestone_index)
    ON DELETE CASCADE
);

CREATE TABLE escrow_attempts (
  network text NOT NULL,
  agreement_id uuid NOT NULL REFERENCES protected_agreements(id) ON DELETE CASCADE,
  milestone_index integer,
  action text NOT NULL CHECK (
    action IN ('fund', 'deliver', 'approve', 'release', 'dispute', 'resolve', 'withdraw_excess')
  ),
  tx_hash text NOT NULL,
  actor_address text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'failed')),
  ledger bigint,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (network, tx_hash)
);

CREATE INDEX escrow_attempts_pending
  ON escrow_attempts (network, agreement_id, created_at DESC)
  WHERE status = 'pending';
