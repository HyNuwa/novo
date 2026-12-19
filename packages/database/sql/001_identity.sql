CREATE TABLE workspace_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  network text NOT NULL,
  address text NOT NULL,
  UNIQUE (network, address)
);

CREATE TABLE login_challenges (
  digest text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);

CREATE TABLE workspace_sessions (
  digest text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES workspace_accounts(id),
  expires_at timestamptz NOT NULL
);
