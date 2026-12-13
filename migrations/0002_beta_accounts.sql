-- Password-based beta accounts. Email remains unverified until transactional email is enabled.
ALTER TABLE readers ADD COLUMN password_hash TEXT;
CREATE INDEX IF NOT EXISTS readers_email_lookup_idx ON readers(email_normalized);
