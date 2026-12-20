CREATE TABLE saved_teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  network text NOT NULL,
  owner_id uuid NOT NULL REFERENCES workspace_accounts(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  recipients jsonb NOT NULL,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX saved_teams_owner_active
  ON saved_teams (network, owner_id, updated_at DESC)
  WHERE archived_at IS NULL;
