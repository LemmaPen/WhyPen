-- WhyPen Hosted Credits Gateway Schema (Cloudflare D1 / SQLite)
-- Run: npx wrangler d1 migrations apply whypen-credits --remote

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  balance_credits INTEGER NOT NULL DEFAULT 0,
  welcome_granted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_email ON otp_codes(email, created_at DESC);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS credit_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pack_id TEXT NOT NULL,
  credits INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  provider TEXT NOT NULL DEFAULT 'creem',
  provider_checkout_id TEXT,
  provider_order_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | paid | refunded | failed
  created_at INTEGER NOT NULL,
  paid_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_orders_user ON credit_orders(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS credit_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delta INTEGER NOT NULL, -- positive for top-up/welcome/refund, negative for AI usage
  balance_after INTEGER NOT NULL,
  kind TEXT NOT NULL, -- welcome | purchase | ai_usage | refund
  meta_json TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ledger_user ON credit_ledger(user_id, created_at DESC);

-- Tracks daily free Cloudflare Workers AI pool usage (scope = 'global' or 'user:<id>')
CREATE TABLE IF NOT EXISTS daily_free_usage (
  day TEXT NOT NULL,
  scope TEXT NOT NULL,
  used_calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, scope)
);
