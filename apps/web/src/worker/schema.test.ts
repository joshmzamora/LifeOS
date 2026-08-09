import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { EMPTY_SNAPSHOT, normalizeLifeOSSnapshot } from "@lifeos/core";
import {
  CURRENT_STORAGE_SCHEMA_VERSION,
  ensureLifeOSSchema,
  type SqlCursorLike,
  type SqlExecutorLike,
} from "./schema";

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

class NodeSqlExecutor implements SqlExecutorLike {
  constructor(private readonly database: DatabaseSync) {}

  exec<T extends Record<string, SqlValue>>(
    query: string,
    ...bindings: SqlValue[]
  ): SqlCursorLike<T> {
    if (bindings.length === 0) {
      this.database.exec(query);
      return cursor<T>([]);
    }

    const statement = this.database.prepare(query);
    const parameters = bindings as Array<string | number | null | Uint8Array>;
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
      return cursor(statement.all(...parameters) as T[]);
    }

    statement.run(...parameters);
    return cursor<T>([]);
  }
}

function cursor<T>(rows: T[]): SqlCursorLike<T> {
  return {
    toArray: () => rows,
    one: () => {
      if (rows.length !== 1) throw new Error(`Expected one row, received ${rows.length}`);
      return rows[0]!;
    },
  };
}

function createV2Database(): DatabaseSync {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE entities (
      entity_type TEXT NOT NULL CHECK (entity_type IN ('event', 'task', 'routine')),
      id TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (entity_type, id)
    );

    CREATE TABLE system_state (
      namespace TEXT PRIMARY KEY CHECK (namespace IN ('scheduler', 'reminders', 'realtime')),
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE audit_history (
      id TEXT PRIMARY KEY,
      occurred_at TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      payload TEXT
    );

    CREATE TABLE metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    INSERT INTO metadata (key, value) VALUES ('schema_version', '2');
    INSERT INTO system_state (namespace, payload, updated_at)
      VALUES ('scheduler', '{"fingerprint":"v2"}', '2026-08-09T08:00:00.000Z');
  `);

  const entities = [
    {
      entityType: "event",
      id: "event-1",
      updatedAt: "2026-08-09T08:01:00.000Z",
      payload: {
        id: "event-1",
        title: "Existing fixed event",
        start: "2026-08-10T15:00:00.000Z",
        end: "2026-08-10T16:00:00.000Z",
        category: "school",
        schedulingType: "fixed",
        createdAt: "2026-08-09T08:00:00.000Z",
        updatedAt: "2026-08-09T08:01:00.000Z",
      },
    },
    {
      entityType: "task",
      id: "task-1",
      updatedAt: "2026-08-09T08:02:00.000Z",
      payload: {
        id: "task-1",
        title: "Existing task",
        due: "2026-08-11T23:59:00.000Z",
        estimatedMinutes: 45,
        priority: "high",
        schedulingType: "flexible",
        completed: false,
        createdAt: "2026-08-09T08:00:00.000Z",
        updatedAt: "2026-08-09T08:02:00.000Z",
      },
    },
    {
      entityType: "routine",
      id: "routine-1",
      updatedAt: "2026-08-09T08:03:00.000Z",
      payload: {
        id: "routine-1",
        title: "Existing routine",
        preferredWindow: { start: "07:00", end: "09:00" },
        daysOfWeek: [1, 3, 5],
        estimatedMinutes: 30,
        schedulingType: "flexible",
        active: true,
        createdAt: "2026-08-09T08:00:00.000Z",
        updatedAt: "2026-08-09T08:03:00.000Z",
      },
    },
  ];

  const insert = database.prepare(
    "INSERT INTO entities (entity_type, id, payload, updated_at) VALUES (?, ?, ?, ?)",
  );
  for (const entity of entities) {
    insert.run(entity.entityType, entity.id, JSON.stringify(entity.payload), entity.updatedAt);
  }

  return database;
}

function rows(database: DatabaseSync, query: string): Record<string, unknown>[] {
  return database.prepare(query).all() as Record<string, unknown>[];
}

describe("LifeOS v3 schema migration", () => {
  it("preserves every v2 Event, Task, and Routine while widening storage", () => {
    const database = createV2Database();
    const before = rows(
      database,
      "SELECT entity_type, id, payload, updated_at FROM entities ORDER BY entity_type, id",
    );

    ensureLifeOSSchema(new NodeSqlExecutor(database));

    const after = rows(
      database,
      "SELECT entity_type, id, payload, updated_at FROM entities ORDER BY entity_type, id",
    );
    expect(after).toEqual(before);
    expect(
      database.prepare("SELECT value FROM metadata WHERE key = 'schema_version'").get(),
    ).toEqual({ value: String(CURRENT_STORAGE_SCHEMA_VERSION) });

    expect(() =>
      database
        .prepare("INSERT INTO entities (entity_type, id, payload, updated_at) VALUES (?, ?, ?, ?)")
        .run("goal", "goal-1", "{}", "2026-08-09T09:00:00.000Z"),
    ).not.toThrow();
    expect(() =>
      database
        .prepare("INSERT INTO system_state (namespace, payload, updated_at) VALUES (?, ?, ?)")
        .run("planning_preferences", "{}", "2026-08-09T09:00:00.000Z"),
    ).not.toThrow();

    const tables = rows(
      database,
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    ).map((row) => row.name);
    expect(tables).toEqual(
      expect.arrayContaining([
        "relationships",
        "plans",
        "planned_blocks",
        "execution_history",
        "health_measurements",
        "ai_proposals",
      ]),
    );

    const indexes = rows(
      database,
      "SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name",
    ).map((row) => row.name);
    expect(indexes).toEqual(
      expect.arrayContaining([
        "relationships_from_idx",
        "relationships_to_idx",
        "planned_blocks_plan_start_idx",
        "execution_entity_start_idx",
        "health_measurements_metric_time_idx",
        "ai_proposals_status_created_idx",
      ]),
    );

    database.close();
  });

  it("is idempotent after reaching schema v3", () => {
    const database = createV2Database();
    const sql = new NodeSqlExecutor(database);

    ensureLifeOSSchema(sql);
    const firstEntities = rows(
      database,
      "SELECT entity_type, id, payload, updated_at FROM entities ORDER BY entity_type, id",
    );
    const firstObjects = rows(
      database,
      "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    );

    ensureLifeOSSchema(sql);

    expect(
      rows(database, "SELECT entity_type, id, payload, updated_at FROM entities ORDER BY entity_type, id"),
    ).toEqual(firstEntities);
    expect(
      rows(database, "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"),
    ).toEqual(firstObjects);
    expect(
      database.prepare("SELECT value FROM metadata WHERE key = 'schema_version'").get(),
    ).toEqual({ value: String(CURRENT_STORAGE_SCHEMA_VERSION) });

    database.close();
  });
});

describe("LifeOS v3 snapshot compatibility", () => {
  it("fills v3 collections when reading a legacy snapshot", () => {
    const legacy = {
      events: [{ id: "event-legacy" }],
      tasks: [],
      routines: [],
      schemaVersion: 2,
    };

    const normalized = normalizeLifeOSSnapshot(legacy as never);

    expect(normalized.events).toEqual(legacy.events);
    expect(normalized.goals).toEqual([]);
    expect(normalized.projects).toEqual([]);
    expect(normalized.courses).toEqual([]);
    expect(normalized.habits).toEqual([]);
    expect(normalized.healthMetrics).toEqual([]);
    expect(normalized.constraints).toEqual([]);
    expect(normalized.relationships).toEqual([]);
    expect(EMPTY_SNAPSHOT.schemaVersion).toBe(3);
  });
});
