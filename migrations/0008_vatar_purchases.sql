CREATE TABLE IF NOT EXISTS vatar_purchase_deliveries (
  purchase_id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES vatar_players(player_id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('test','live')),
  delivered_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS vatar_purchase_deliveries_player ON vatar_purchase_deliveries(player_id);
CREATE TABLE IF NOT EXISTS vatar_entitlements (
  player_id TEXT NOT NULL REFERENCES vatar_players(player_id) ON DELETE CASCADE,
  entitlement TEXT NOT NULL,
  purchase_id TEXT NOT NULL UNIQUE REFERENCES vatar_purchase_deliveries(purchase_id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (player_id, entitlement, purchase_id)
);
CREATE TABLE IF NOT EXISTS vatar_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  mode TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
