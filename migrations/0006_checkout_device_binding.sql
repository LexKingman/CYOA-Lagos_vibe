-- Bind each new checkout to the browser/device session that initiated it.
-- Existing checkouts remain recoverable through their original reader_id.
ALTER TABLE checkouts ADD COLUMN device_id TEXT REFERENCES devices(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS checkouts_device_idx ON checkouts(device_id, created_at);

-- Preserve device association for purchases that already have a recovery-code record.
UPDATE checkouts
   SET device_id = (
     SELECT rc.current_device_id FROM restore_codes rc
      WHERE rc.checkout_id = checkouts.id
        AND rc.current_device_id IS NOT NULL
        AND rc.revoked_at IS NULL
      LIMIT 1
   )
 WHERE device_id IS NULL
   AND EXISTS (
     SELECT 1 FROM restore_codes rc
      WHERE rc.checkout_id = checkouts.id
        AND rc.current_device_id IS NOT NULL
        AND rc.revoked_at IS NULL
   );
