PRAGMA foreign_keys = ON;

-- Reader accounts may begin anonymously and later attach a verified email.
CREATE TABLE IF NOT EXISTS readers (
  id TEXT PRIMARY KEY,
  email TEXT,
  email_normalized TEXT UNIQUE,
  email_verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (email IS NULL OR email_normalized IS NOT NULL)
);

-- Three active devices per reader account. Revocation is soft and auditable.
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  reader_id TEXT NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Unknown device',
  device_secret_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  revoked_at TEXT,
  UNIQUE(reader_id, id)
);
CREATE INDEX IF NOT EXISTS devices_reader_active_idx ON devices(reader_id, revoked_at);

-- Store only hashes of bearer tokens; raw tokens exist only on the client.
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  reader_id TEXT NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  device_id TEXT REFERENCES devices(id) ON DELETE SET NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS sessions_reader_active_idx ON sessions(reader_id, revoked_at, expires_at);
CREATE INDEX IF NOT EXISTS sessions_device_idx ON sessions(device_id);

-- Single-use, short-lived email verification/login links.
CREATE TABLE IF NOT EXISTS email_tokens (
  id TEXT PRIMARY KEY,
  reader_id TEXT REFERENCES readers(id) ON DELETE CASCADE,
  email_normalized TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email','login','link_account')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  request_ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS email_tokens_expiry_idx ON email_tokens(expires_at, consumed_at);

-- A checkout is intent, not proof of payment.
CREATE TABLE IF NOT EXISTS checkouts (
  id TEXT PRIMARY KEY,
  reader_id TEXT NOT NULL REFERENCES readers(id),
  provider TEXT NOT NULL,
  provider_reference TEXT NOT NULL UNIQUE,
  sku_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','paid','failed','refunded','expired')),
  email_snapshot TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS checkouts_reader_idx ON checkouts(reader_id, created_at);

-- Append-only payment facts. Refunds reverse a purchase; never delete the purchase.
CREATE TABLE IF NOT EXISTS purchase_events (
  id TEXT PRIMARY KEY,
  checkout_id TEXT NOT NULL REFERENCES checkouts(id),
  reader_id TEXT NOT NULL REFERENCES readers(id),
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('payment_succeeded','payment_refunded','payment_failed')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  raw_payload_json TEXT,
  UNIQUE(provider, provider_event_id)
);
CREATE INDEX IF NOT EXISTS purchase_events_reader_idx ON purchase_events(reader_id, occurred_at);
CREATE INDEX IF NOT EXISTS purchase_events_checkout_idx ON purchase_events(checkout_id, occurred_at);

-- Recovery codes are random, single-purpose secrets; persist only a hash.
CREATE TABLE IF NOT EXISTS restore_codes (
  id TEXT PRIMARY KEY,
  reader_id TEXT NOT NULL REFERENCES readers(id),
  code_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT,
  revoked_at TEXT,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS restore_codes_reader_idx ON restore_codes(reader_id, revoked_at);

-- Webhook idempotency / audit record, including events we intentionally ignore.
CREATE TABLE IF NOT EXISTS webhook_events (
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  processed_at TEXT,
  outcome TEXT NOT NULL DEFAULT 'received',
  PRIMARY KEY(provider, provider_event_id)
);

-- Consent is purpose-specific and versioned; withdrawal is a new event.
CREATE TABLE IF NOT EXISTS privacy_consents (
  id TEXT PRIMARY KEY,
  reader_id TEXT NOT NULL REFERENCES readers(id),
  purpose TEXT NOT NULL CHECK (purpose IN ('account_email','purchase_restore','product_updates','analytics')),
  policy_version TEXT NOT NULL,
  granted_at TEXT,
  withdrawn_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS privacy_consents_reader_idx ON privacy_consents(reader_id, purpose, created_at);

-- Cloud-synced saves are optional; keep story state as versioned JSON.
CREATE TABLE IF NOT EXISTS reader_progress (
  id TEXT PRIMARY KEY,
  reader_id TEXT NOT NULL REFERENCES readers(id) ON DELETE CASCADE,
  slot_name TEXT NOT NULL DEFAULT 'Main',
  story_version TEXT NOT NULL,
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(reader_id, slot_name)
);
CREATE INDEX IF NOT EXISTS reader_progress_reader_idx ON reader_progress(reader_id, updated_at);
