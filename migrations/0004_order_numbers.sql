ALTER TABLE shop_orders ADD COLUMN order_number INTEGER CHECK (order_number >= 1001);
ALTER TABLE shop_orders ADD COLUMN email_uses_order_number INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop_orders ADD COLUMN notice_uses_order_number INTEGER NOT NULL DEFAULT 0;

WITH numbered AS (
  SELECT reference, 1000 + ROW_NUMBER() OVER (ORDER BY created_at, reference) AS number
  FROM shop_orders
)
UPDATE shop_orders
SET order_number = (SELECT number FROM numbered WHERE numbered.reference = shop_orders.reference);

CREATE UNIQUE INDEX shop_order_numbers ON shop_orders (order_number);

CREATE TRIGGER shop_assign_order_number
AFTER INSERT ON shop_orders
WHEN NEW.order_number IS NULL
BEGIN
  UPDATE shop_orders
  SET order_number = (SELECT COALESCE(MAX(order_number), 1000) + 1 FROM shop_orders)
  WHERE reference = NEW.reference;
END;
