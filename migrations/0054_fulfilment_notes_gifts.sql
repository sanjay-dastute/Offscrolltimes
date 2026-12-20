-- Dispatches recorded automatically once an edition's dispatch date passes.
ALTER TABLE editions ADD COLUMN fulfilment_recorded_at INTEGER;
-- Private admin reference notes on a subscription.
ALTER TABLE customer_subscriptions ADD COLUMN admin_notes TEXT NOT NULL DEFAULT '';
-- Gift subscriptions: the delivery address belongs to the recipient.
ALTER TABLE customer_subscriptions ADD COLUMN is_gift INTEGER NOT NULL DEFAULT 0 CHECK(is_gift IN (0,1));
ALTER TABLE customer_subscriptions ADD COLUMN gift_from TEXT;
ALTER TABLE customer_subscriptions ADD COLUMN gift_message TEXT;
