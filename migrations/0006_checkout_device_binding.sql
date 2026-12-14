-- Bind each new checkout to the browser/device session that initiated it.
-- Existing checkouts remain recoverable through their original reader_id.
ALTER TABLE checkouts ADD COLUMN device_id TEXT REFERENCES devices(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS checkouts_device_idx ON checkouts(device_id, created_at);
