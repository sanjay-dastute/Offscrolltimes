-- Filename kept because production D1 records applied migrations by name.
-- Generic renewal fields only; the retired Stripe provider has been removed.
ALTER TABLE customer_subscriptions ADD COLUMN payment_provider TEXT NOT NULL DEFAULT 'razorpay';
ALTER TABLE customer_subscriptions ADD COLUMN renewal_at INTEGER;
ALTER TABLE customer_subscriptions ADD COLUMN renewal_amount_minor INTEGER;
