CREATE TABLE settlement_checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  report jsonb NOT NULL
);

CREATE TABLE settlement_notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  check_id bigint NOT NULL REFERENCES settlement_checks(id),
  message text NOT NULL,
  sent_at timestamptz
);

CREATE INDEX settlement_pending ON settlement_notifications (id) WHERE sent_at IS NULL;
