ALTER TABLE shop_orders ADD COLUMN shipping_requested_at INTEGER;
ALTER TABLE shop_orders ADD COLUMN terms_document TEXT;
ALTER TABLE shop_orders ADD COLUMN terminal_at INTEGER;
ALTER TABLE shop_orders ADD COLUMN webhook_version INTEGER NOT NULL DEFAULT 0;
