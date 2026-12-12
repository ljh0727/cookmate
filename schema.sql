CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  verified_at INTEGER,
  disabled_at INTEGER,
  auth_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS verification_codes (
  email TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  code_signature TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS password_resets (
  email TEXT PRIMARY KEY,
  code_signature TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS image_blobs (
  hash TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  data BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS recipe_images (
  user_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  image_data TEXT NOT NULL DEFAULT '',
  image_hash TEXT,
  PRIMARY KEY (user_id, recipe_id, position)
);

CREATE INDEX IF NOT EXISTS idx_recipe_images_recipe ON recipe_images(user_id, recipe_id, position);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS default_recipes (
  id TEXT PRIMARY KEY,
  source_user_id TEXT NOT NULL,
  source_recipe_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_default_recipes_source ON default_recipes(source_user_id, source_recipe_id);
CREATE INDEX IF NOT EXISTS idx_default_recipes_sync ON default_recipes(updated_at, id);

CREATE TABLE IF NOT EXISTS default_images (
  default_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  image_data TEXT NOT NULL DEFAULT '',
  image_hash TEXT,
  PRIMARY KEY (default_id, position)
);

CREATE INDEX IF NOT EXISTS idx_recipe_images_hash ON recipe_images(image_hash);
CREATE INDEX IF NOT EXISTS idx_default_images_hash ON default_images(image_hash);

CREATE TABLE IF NOT EXISTS hidden_defaults (
  user_id TEXT NOT NULL,
  default_id TEXT NOT NULL,
  hidden_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, default_id)
);

CREATE TABLE IF NOT EXISTS default_preferences (
  user_id TEXT PRIMARY KEY,
  reset_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS registration_requests (
  email TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  requested_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS recipes (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  synced_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_recipes_sync ON recipes(user_id, synced_at, id);

CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  key TEXT PRIMARY KEY,
  window_started_at INTEGER NOT NULL,
  count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS revoked_tokens (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expiry ON revoked_tokens(expires_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC, id DESC);
