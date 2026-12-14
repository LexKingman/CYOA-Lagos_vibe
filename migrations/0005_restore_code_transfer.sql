-- Recovery codes represent a single active device licence.
-- The purchase remains tied to its checkout; ownership moves by changing reader_id.
ALTER TABLE restore_codes ADD COLUMN checkout_id TEXT REFERENCES checkouts(id);
ALTER TABLE restore_codes ADD COLUMN current_device_id TEXT REFERENCES devices(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS restore_codes_checkout_idx ON restore_codes(checkout_id) WHERE checkout_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS restore_codes_code_active_idx ON restore_codes(code_hash, revoked_at);
