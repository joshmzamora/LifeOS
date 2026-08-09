export const CURRENT_STORAGE_SCHEMA_VERSION = 5;

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

export interface SqlCursorLike<T> {
  toArray(): T[];
  one(): T;
}

export interface SqlExecutorLike {
  exec<T extends Record<string, SqlValue>>(
    query: string,
    ...bindings: SqlValue[]
  ): SqlCursorLike<T>;
}

interface NameRow extends Record<string, SqlValue> {
  name: string;
}

interface MetadataRow extends Record<string, SqlValue> {
  key: string;
  value: string;
}

function tableExists(sql: SqlExecutorLike, table: string): boolean {
  return sql.exec<NameRow>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", table).toArray().length > 0;
}

function ensureMetadataTable(sql: SqlExecutorLike): void {
  sql.exec(`CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
}

function setSchemaVersion(sql: SqlExecutorLike, version: number): void {
  sql.exec(
    `INSERT INTO metadata (key, value) VALUES ('schema_version', ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    String(version),
  );
}

function readSchemaVersion(sql: SqlExecutorLike): number {
  const row = sql.exec<MetadataRow>("SELECT key, value FROM metadata WHERE key = 'schema_version'").toArray()[0];
  const parsed = Number(row?.value ?? "1");
  return Number.isFinite(parsed) ? parsed : 1;
}

function createBaseTablesV3(sql: SqlExecutorLike): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS entities (
      entity_type TEXT NOT NULL,
      id TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (entity_type, id)
    );
    CREATE TABLE IF NOT EXISTS system_state (
      namespace TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_history (
      id TEXT PRIMARY KEY,
      occurred_at TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      payload TEXT
    );
    CREATE TABLE IF NOT EXISTS metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

function createV3DomainTables(sql: SqlExecutorLike): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS relationships (
      id TEXT PRIMARY KEY,
      relationship_type TEXT NOT NULL,
      from_type TEXT NOT NULL,
      from_id TEXT NOT NULL,
      to_type TEXT NOT NULL,
      to_id TEXT NOT NULL,
      role TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS relationships_from_idx ON relationships (from_type, from_id);
    CREATE INDEX IF NOT EXISTS relationships_to_idx ON relationships (to_type, to_id);
    CREATE INDEX IF NOT EXISTS relationships_type_idx ON relationships (relationship_type);

    CREATE TABLE IF NOT EXISTS plans (
      id TEXT PRIMARY KEY,
      window_start TEXT NOT NULL,
      window_end TEXT NOT NULL,
      generated_at TEXT NOT NULL,
      scheduler_version TEXT NOT NULL,
      input_fingerprint TEXT NOT NULL,
      status TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS plans_window_idx ON plans (window_start, window_end);
    CREATE INDEX IF NOT EXISTS plans_status_idx ON plans (status, generated_at);

    CREATE TABLE IF NOT EXISTS planned_blocks (
      id TEXT PRIMARY KEY,
      plan_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      start_at TEXT NOT NULL,
      end_at TEXT NOT NULL,
      reason TEXT,
      state TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS planned_blocks_plan_start_idx ON planned_blocks (plan_id, start_at);
    CREATE INDEX IF NOT EXISTS planned_blocks_entity_idx ON planned_blocks (entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS planned_blocks_time_idx ON planned_blocks (start_at, end_at);

    CREATE TABLE IF NOT EXISTS execution_history (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      planned_block_id TEXT,
      occurrence_key TEXT,
      started_at TEXT,
      ended_at TEXT,
      status TEXT NOT NULL,
      actual_minutes INTEGER,
      metrics TEXT,
      recorded_at TEXT NOT NULL,
      source TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS execution_entity_start_idx ON execution_history (entity_type, entity_id, started_at);
    CREATE INDEX IF NOT EXISTS execution_planned_block_idx ON execution_history (planned_block_id);
    CREATE INDEX IF NOT EXISTS execution_recorded_at_idx ON execution_history (recorded_at);

    CREATE TABLE IF NOT EXISTS health_measurements (
      id TEXT PRIMARY KEY,
      metric_id TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      value REAL NOT NULL,
      unit TEXT NOT NULL,
      source TEXT,
      metadata TEXT
    );
    CREATE INDEX IF NOT EXISTS health_measurements_metric_time_idx ON health_measurements (metric_id, recorded_at);
  `);
}

function createV4AITables(sql: SqlExecutorLike): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS ai_proposals (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL,
      capability_id TEXT NOT NULL,
      prompt_version TEXT NOT NULL,
      context_version TEXT NOT NULL,
      structured_output_version TEXT NOT NULL,
      status TEXT NOT NULL,
      source_planning_state_version INTEGER NOT NULL,
      source_published_revision INTEGER NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      approved_at TEXT,
      rejected_at TEXT,
      applied_at TEXT
    );
    CREATE INDEX IF NOT EXISTS ai_proposals_status_created_idx ON ai_proposals (status, created_at);
    CREATE INDEX IF NOT EXISTS ai_proposals_request_idx ON ai_proposals (request_id);
  `);
}

function createV5AttentionTables(sql: SqlExecutorLike): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS attention_items (
      id TEXT PRIMARY KEY,
      dedupe_key TEXT NOT NULL UNIQUE,
      dominance_key TEXT NOT NULL,
      dominance_rank INTEGER NOT NULL,
      kind TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_occurrence_key TEXT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      condition_hash TEXT NOT NULL,
      action_at TEXT,
      payload TEXT NOT NULL,
      first_detected_at TEXT NOT NULL,
      last_detected_at TEXT NOT NULL,
      activated_at TEXT NOT NULL,
      acknowledged_at TEXT,
      snoozed_until TEXT,
      resolved_at TEXT,
      updated_at TEXT NOT NULL,
      version INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS attention_status_severity_idx ON attention_items (status, severity, action_at);
    CREATE INDEX IF NOT EXISTS attention_source_idx ON attention_items (source_type, source_id);
    CREATE INDEX IF NOT EXISTS attention_kind_status_idx ON attention_items (kind, status);

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      device_label TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_success_at TEXT,
      last_failure_at TEXT,
      failure_count INTEGER NOT NULL DEFAULT 0,
      disabled_at TEXT
    );
    CREATE INDEX IF NOT EXISTS push_subscriptions_active_idx ON push_subscriptions (disabled_at, created_at);

    CREATE TABLE IF NOT EXISTS push_dispatches (
      id TEXT PRIMARY KEY,
      notification_key TEXT NOT NULL UNIQUE,
      attention_id TEXT NOT NULL,
      condition_hash TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL,
      attempt INTEGER NOT NULL DEFAULT 0,
      not_before TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      sent_at TEXT,
      error_code TEXT,
      local_day_key TEXT
    );
    CREATE INDEX IF NOT EXISTS push_dispatches_due_idx ON push_dispatches (status, not_before);
    CREATE INDEX IF NOT EXISTS push_dispatches_attention_idx ON push_dispatches (attention_id, status);
    CREATE INDEX IF NOT EXISTS push_dispatches_day_idx ON push_dispatches (local_day_key, status);

    CREATE TABLE IF NOT EXISTS push_deliveries (
      id TEXT PRIMARY KEY,
      dispatch_id TEXT NOT NULL,
      attention_id TEXT NOT NULL,
      subscription_id TEXT NOT NULL,
      condition_hash TEXT NOT NULL,
      status TEXT NOT NULL,
      attempt INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_attempt_at TEXT,
      sent_at TEXT,
      response_status INTEGER,
      error_code TEXT,
      UNIQUE (dispatch_id, subscription_id, attempt)
    );
    CREATE INDEX IF NOT EXISTS push_deliveries_dispatch_idx ON push_deliveries (dispatch_id, subscription_id, status);
    CREATE INDEX IF NOT EXISTS push_deliveries_attention_idx ON push_deliveries (attention_id, status);
    CREATE INDEX IF NOT EXISTS push_deliveries_subscription_idx ON push_deliveries (subscription_id, status);
  `);
}

function migrateLegacyEntities(sql: SqlExecutorLike): void {
  sql.exec(`
    DROP TABLE IF EXISTS entities_v3;
    CREATE TABLE entities_v3 (
      entity_type TEXT NOT NULL,
      id TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (entity_type, id)
    );
    INSERT INTO entities_v3 (entity_type, id, payload, updated_at)
      SELECT entity_type, id, payload, updated_at FROM entities;
    DROP TABLE entities;
    ALTER TABLE entities_v3 RENAME TO entities;
  `);
}

function migrateLegacySystemState(sql: SqlExecutorLike): void {
  if (!tableExists(sql, "system_state")) {
    sql.exec(`CREATE TABLE system_state (namespace TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL);`);
    return;
  }
  sql.exec(`
    DROP TABLE IF EXISTS system_state_v3;
    CREATE TABLE system_state_v3 (
      namespace TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT INTO system_state_v3 (namespace, payload, updated_at)
      SELECT namespace, payload, updated_at FROM system_state;
    DROP TABLE system_state;
    ALTER TABLE system_state_v3 RENAME TO system_state;
  `);
}

export function ensureLifeOSSchema(sql: SqlExecutorLike): void {
  const hasEntities = tableExists(sql, "entities");
  if (!hasEntities) {
    createBaseTablesV3(sql);
    createV3DomainTables(sql);
    createV4AITables(sql);
    createV5AttentionTables(sql);
    setSchemaVersion(sql, CURRENT_STORAGE_SCHEMA_VERSION);
    return;
  }

  ensureMetadataTable(sql);
  const currentVersion = readSchemaVersion(sql);
  if (currentVersion < 3) {
    migrateLegacyEntities(sql);
    migrateLegacySystemState(sql);
  }
  createBaseTablesV3(sql);
  createV3DomainTables(sql);
  createV4AITables(sql);
  createV5AttentionTables(sql);
  setSchemaVersion(sql, CURRENT_STORAGE_SCHEMA_VERSION);
}
