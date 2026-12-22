-- Radar de Preço CE — captura agendada e snapshots no Cloudflare D1.
-- O snapshot publicado é sempre a execução (capture_runs) com status
-- 'completed' e published_at preenchido; execuções incompletas não sobrescrevem
-- o último snapshot publicado.

CREATE TABLE IF NOT EXISTS capture_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_date TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  published_at TEXT,
  total_chains INTEGER NOT NULL DEFAULT 0,
  chains_done INTEGER NOT NULL DEFAULT 0,
  chains_error INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_capture_runs_status
  ON capture_runs (status, completed_at DESC);

CREATE TABLE IF NOT EXISTS capture_run_chains (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER NOT NULL REFERENCES capture_runs (id) ON DELETE CASCADE,
  chain_slug TEXT NOT NULL,
  chain_name TEXT NOT NULL,
  city TEXT,
  market_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'done', 'error')),
  attempts INTEGER NOT NULL DEFAULT 0,
  total REAL,
  found INTEGER NOT NULL DEFAULT 0,
  total_items INTEGER NOT NULL DEFAULT 0,
  coverage REAL NOT NULL DEFAULT 0,
  complete INTEGER NOT NULL DEFAULT 0,
  missing_json TEXT NOT NULL DEFAULT '[]',
  snapshot_json TEXT,
  error TEXT,
  started_at TEXT,
  finished_at TEXT,
  elapsed_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (run_id, chain_slug)
);

CREATE INDEX IF NOT EXISTS idx_capture_run_chains_pending
  ON capture_run_chains (run_id, status, id);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chain_slug TEXT NOT NULL,
  chain_name TEXT NOT NULL,
  product_key TEXT NOT NULL,
  name TEXT NOT NULL,
  brand TEXT,
  ean TEXT,
  price REAL NOT NULL CHECK (price > 0),
  list_price REAL,
  package_size REAL,
  package_unit TEXT,
  unit_price REAL,
  url TEXT NOT NULL,
  image_url TEXT,
  access TEXT NOT NULL,
  collected_at TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (chain_slug, product_key)
);

CREATE INDEX IF NOT EXISTS idx_products_chain
  ON products (chain_slug);

CREATE TABLE IF NOT EXISTS price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER,
  product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  chain_slug TEXT NOT NULL,
  product_key TEXT NOT NULL,
  price REAL NOT NULL,
  list_price REAL,
  unit_price REAL,
  recorded_at TEXT NOT NULL,
  UNIQUE (run_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_price_history_product
  ON price_history (product_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_price_history_recorded
  ON price_history (recorded_at);

CREATE TABLE IF NOT EXISTS capture_terms (
  run_id INTEGER NOT NULL REFERENCES capture_runs (id) ON DELETE CASCADE,
  chain_slug TEXT NOT NULL,
  term_key TEXT NOT NULL,
  term TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'done'
    CHECK (status IN ('done', 'error')),
  error TEXT,
  elapsed_ms INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (run_id, chain_slug, term_key)
);

CREATE TABLE IF NOT EXISTS capture_term_products (
  run_id INTEGER NOT NULL REFERENCES capture_runs (id) ON DELETE CASCADE,
  chain_slug TEXT NOT NULL,
  term_key TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  product_key TEXT NOT NULL,
  PRIMARY KEY (run_id, chain_slug, term_key, product_id)
);

CREATE INDEX IF NOT EXISTS idx_capture_term_products_term
  ON capture_term_products (run_id, term_key, chain_slug);
