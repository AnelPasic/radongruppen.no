CREATE TABLE shop_admin_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE INDEX shop_admin_sessions_expiry ON shop_admin_sessions (expires_at);

ALTER TABLE shop_orders ADD COLUMN notice_started_at INTEGER;
ALTER TABLE shop_orders ADD COLUMN notice_sent_at INTEGER;
