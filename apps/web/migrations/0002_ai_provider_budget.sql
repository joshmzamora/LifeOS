CREATE TABLE IF NOT EXISTS ai_provider_budget_reservations (
  reservation_id TEXT PRIMARY KEY,
  budget_day TEXT NOT NULL,
  request_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  reserved_microusd INTEGER NOT NULL CHECK (reserved_microusd >= 0),
  actual_microusd INTEGER CHECK (actual_microusd IS NULL OR actual_microusd >= 0),
  status TEXT NOT NULL CHECK (status IN ('reserved', 'committed', 'released')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ai_provider_budget_day_status_idx
  ON ai_provider_budget_reservations (budget_day, status);

CREATE INDEX IF NOT EXISTS ai_provider_budget_request_idx
  ON ai_provider_budget_reservations (request_id);
