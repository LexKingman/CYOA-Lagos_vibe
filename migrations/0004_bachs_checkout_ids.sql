-- Keep Bachs' hosted checkout ID separately from our own immutable order reference.
ALTER TABLE checkouts ADD COLUMN provider_checkout_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS checkouts_provider_checkout_idx ON checkouts(provider, provider_checkout_id) WHERE provider_checkout_id IS NOT NULL;
