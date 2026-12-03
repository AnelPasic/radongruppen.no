CREATE TABLE shop_orders (
  reference TEXT PRIMARY KEY NOT NULL,
  attempt TEXT UNIQUE NOT NULL,
  view_token TEXT UNIQUE NOT NULL,
  merchant TEXT NOT NULL,
  terms_version TEXT NOT NULL,
  lines TEXT NOT NULL,
  subtotal INTEGER NOT NULL CHECK (subtotal > 0),
  shipping_id TEXT NOT NULL,
  shipping_price INTEGER NOT NULL CHECK (shipping_price > 0),
  total INTEGER NOT NULL CHECK (total = subtotal + shipping_price),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','AUTHORIZED','CAPTURED','CANCELLED','ABORTED','EXPIRED','REFUNDED')),
  captured INTEGER NOT NULL DEFAULT 0 CHECK (captured IN (0, total)),
  refunded INTEGER NOT NULL DEFAULT 0 CHECK (refunded IN (0, captured)),
  profile TEXT,
  profile_verified INTEGER NOT NULL DEFAULT 0,
  redirect_url TEXT,
  review INTEGER NOT NULL DEFAULT 0,
  shipped_at INTEGER,
  email_started_at INTEGER,
  email_sent_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  next_sync_at INTEGER NOT NULL,
  lease_owner TEXT,
  lease_until INTEGER
) STRICT;

CREATE INDEX shop_sync ON shop_orders (merchant, next_sync_at);
CREATE INDEX shop_recent ON shop_orders (created_at DESC);

CREATE TABLE shop_actions (
  reference TEXT NOT NULL REFERENCES shop_orders(reference),
  operation TEXT NOT NULL CHECK (operation IN ('capture','cancel','refund','ship')),
  performed_at INTEGER NOT NULL,
  PRIMARY KEY (reference, operation)
) STRICT;

CREATE TABLE shop_limits (
  bucket TEXT PRIMARY KEY NOT NULL,
  hits INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX shop_limits_expiry ON shop_limits (expires_at);
