import type {
  EntityRelationship,
  EntityType,
  LifeOSEntity,
  PlanningPreferences,
} from "@lifeos/core";
import { canonicalStringify } from "@lifeos/scheduler";
import {
  schedulerProjectionChanged,
  triggerForEntity,
  type PlanningAffectedEntity,
  type PlanningChangeRequest,
} from "../automatic-replanning";
import { readPlanningPreferences } from "../plan-orchestration";
import type { SqlExecutorLike } from "../schema";
import {
  AIContractError,
  type AIResourceVersionReference,
  type ProposedMutation,
  validateEntityPayload,
  validatePlanningPreferences,
} from "./contracts";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface EntityRow extends Record<string, SqlScalar> {
  entity_type: EntityType;
  id: string;
  payload: string;
  updated_at: string;
}

interface RelationshipRow extends Record<string, SqlScalar> {
  id: string;
  relationship_type: EntityRelationship["type"];
  from_type: EntityType;
  from_id: string;
  to_type: EntityType;
  to_id: string;
  role: string | null;
  created_at: string;
}

interface SystemStateRow extends Record<string, SqlScalar> {
  namespace: string;
  payload: string;
  updated_at: string;
}

export interface AppliedMutation {
  mutation: ProposedMutation;
  changed: boolean;
  resourceType: "entity" | "relationship" | "planning_preferences";
  resourceId: string;
  entityType?: EntityType;
  before?: unknown;
  after?: unknown;
}

export interface AppliedMutationBatch {
  applied: AppliedMutation[];
  planningChanges: PlanningChangeRequest[];
}

const ABSENT_VERSION = "__absent__";

function parseEntity(row: EntityRow): LifeOSEntity {
  return JSON.parse(row.payload) as LifeOSEntity;
}

function readEntityRow(sql: SqlExecutorLike, entityType: EntityType, id: string): EntityRow | null {
  return (
    sql
      .exec<EntityRow>(
        `SELECT entity_type, id, payload, updated_at
         FROM entities WHERE entity_type = ? AND id = ? LIMIT 1`,
        entityType,
        id,
      )
      .toArray()[0] ?? null
  );
}

function readRelationshipRow(sql: SqlExecutorLike, id: string): RelationshipRow | null {
  return (
    sql
      .exec<RelationshipRow>(
        `SELECT id, relationship_type, from_type, from_id, to_type, to_id, role, created_at
         FROM relationships WHERE id = ? LIMIT 1`,
        id,
      )
      .toArray()[0] ?? null
  );
}

function relationshipFromRow(row: RelationshipRow): EntityRelationship {
  return {
    id: row.id,
    type: row.relationship_type,
    from: { entityType: row.from_type, entityId: row.from_id },
    to: { entityType: row.to_type, entityId: row.to_id },
    role: row.role ?? undefined,
    createdAt: row.created_at,
  };
}

function entityExists(sql: SqlExecutorLike, entityType: EntityType, id: string): boolean {
  return readEntityRow(sql, entityType, id) !== null;
}

function planningPreferencesRow(sql: SqlExecutorLike): SystemStateRow | null {
  return (
    sql
      .exec<SystemStateRow>(
        `SELECT namespace, payload, updated_at FROM system_state
         WHERE namespace = 'planning_preferences' LIMIT 1`,
      )
      .toArray()[0] ?? null
  );
}

function normalizeCreatedEntity(entityType: EntityType, entity: LifeOSEntity, at: string): LifeOSEntity {
  const normalized = {
    ...entity,
    createdAt: at,
    updatedAt: at,
    source: { kind: "ai" as const },
  } as LifeOSEntity;
  if (entityType === "constraint") {
    return { ...normalized, constraintSource: "ai" } as LifeOSEntity;
  }
  return normalized;
}

function changedPatch(previous: LifeOSEntity, changes: Record<string, unknown>): boolean {
  const source = previous as unknown as Record<string, unknown>;
  return Object.entries(changes).some(([key, value]) => canonicalStringify(source[key]) !== canonicalStringify(value));
}

function planningChangeForEntity(
  entityType: EntityType,
  entityId: string,
  previous: LifeOSEntity | null,
  next: LifeOSEntity | null,
): PlanningChangeRequest | null {
  const triggerCode = triggerForEntity(entityType);
  if (!triggerCode || !schedulerProjectionChanged(entityType, previous, next)) return null;
  return {
    triggerCode,
    affectedEntities: [{ entityType, entityId }],
    changedFields: [`${entityType}.scheduler_projection`],
  };
}

function ensureRelationshipEndpoints(sql: SqlExecutorLike, relationship: EntityRelationship): void {
  if (!entityExists(sql, relationship.from.entityType, relationship.from.entityId)) {
    throw new AIContractError("relationship.from does not exist", "entity_not_found", 404);
  }
  if (!entityExists(sql, relationship.to.entityType, relationship.to.entityId)) {
    throw new AIContractError("relationship.to does not exist", "entity_not_found", 404);
  }
}

function applyOne(sql: SqlExecutorLike, mutation: ProposedMutation, at: string): { applied: AppliedMutation; planningChange?: PlanningChangeRequest } {
  if (mutation.type === "create_entity") {
    if (readEntityRow(sql, mutation.entityType, mutation.entity.id)) {
      throw new AIContractError("Entity already exists", "entity_conflict", 409);
    }
    const entity = validateEntityPayload(
      mutation.entityType,
      normalizeCreatedEntity(mutation.entityType, mutation.entity, at),
    );
    sql.exec(
      `INSERT INTO entities (entity_type, id, payload, updated_at) VALUES (?, ?, ?, ?)`,
      mutation.entityType,
      entity.id,
      JSON.stringify(entity),
      at,
    );
    return {
      applied: {
        mutation,
        changed: true,
        resourceType: "entity",
        resourceId: entity.id,
        entityType: mutation.entityType,
        after: entity,
      },
      planningChange: planningChangeForEntity(mutation.entityType, entity.id, null, entity) ?? undefined,
    };
  }

  if (mutation.type === "update_entity") {
    const row = readEntityRow(sql, mutation.entityType, mutation.entityId);
    if (!row) throw new AIContractError("Entity was not found", "entity_not_found", 404);
    if (row.updated_at !== mutation.expectedUpdatedAt) {
      throw new AIContractError("Entity changed since the proposal was created", "proposal_stale", 409);
    }
    const previous = parseEntity(row);
    if (!changedPatch(previous, mutation.changes)) {
      return {
        applied: {
          mutation,
          changed: false,
          resourceType: "entity",
          resourceId: mutation.entityId,
          entityType: mutation.entityType,
          before: previous,
          after: previous,
        },
      };
    }
    const next = validateEntityPayload(mutation.entityType, {
      ...previous,
      ...mutation.changes,
      id: previous.id,
      createdAt: previous.createdAt,
      updatedAt: at,
    });
    sql.exec(
      `UPDATE entities SET payload = ?, updated_at = ? WHERE entity_type = ? AND id = ?`,
      JSON.stringify(next),
      at,
      mutation.entityType,
      mutation.entityId,
    );
    return {
      applied: {
        mutation,
        changed: true,
        resourceType: "entity",
        resourceId: mutation.entityId,
        entityType: mutation.entityType,
        before: previous,
        after: next,
      },
      planningChange: planningChangeForEntity(mutation.entityType, mutation.entityId, previous, next) ?? undefined,
    };
  }

  if (mutation.type === "delete_entity") {
    const row = readEntityRow(sql, mutation.entityType, mutation.entityId);
    if (!row) throw new AIContractError("Entity was not found", "entity_not_found", 404);
    if (row.updated_at !== mutation.expectedUpdatedAt) {
      throw new AIContractError("Entity changed since the proposal was created", "proposal_stale", 409);
    }
    const previous = parseEntity(row);
    sql.exec("DELETE FROM entities WHERE entity_type = ? AND id = ?", mutation.entityType, mutation.entityId);
    return {
      applied: {
        mutation,
        changed: true,
        resourceType: "entity",
        resourceId: mutation.entityId,
        entityType: mutation.entityType,
        before: previous,
      },
      planningChange: planningChangeForEntity(mutation.entityType, mutation.entityId, previous, null) ?? undefined,
    };
  }

  if (mutation.type === "create_relationship") {
    if (readRelationshipRow(sql, mutation.relationship.id)) {
      throw new AIContractError("Relationship already exists", "relationship_conflict", 409);
    }
    ensureRelationshipEndpoints(sql, mutation.relationship);
    const relationship: EntityRelationship = { ...mutation.relationship, createdAt: at };
    sql.exec(
      `INSERT INTO relationships
       (id, relationship_type, from_type, from_id, to_type, to_id, role, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      relationship.id,
      relationship.type,
      relationship.from.entityType,
      relationship.from.entityId,
      relationship.to.entityType,
      relationship.to.entityId,
      relationship.role ?? null,
      relationship.createdAt,
    );
    return {
      applied: {
        mutation,
        changed: true,
        resourceType: "relationship",
        resourceId: relationship.id,
        after: relationship,
      },
      planningChange: {
        triggerCode: "relationship_changed",
        affectedEntities: [
          { entityType: relationship.from.entityType, entityId: relationship.from.entityId },
          { entityType: relationship.to.entityType, entityId: relationship.to.entityId },
        ],
        changedFields: ["relationship.created"],
      },
    };
  }

  if (mutation.type === "delete_relationship") {
    const row = readRelationshipRow(sql, mutation.relationshipId);
    if (!row) throw new AIContractError("Relationship was not found", "relationship_not_found", 404);
    const previous = relationshipFromRow(row);
    sql.exec("DELETE FROM relationships WHERE id = ?", mutation.relationshipId);
    return {
      applied: {
        mutation,
        changed: true,
        resourceType: "relationship",
        resourceId: mutation.relationshipId,
        before: previous,
      },
      planningChange: {
        triggerCode: "relationship_changed",
        affectedEntities: [
          { entityType: previous.from.entityType, entityId: previous.from.entityId },
          { entityType: previous.to.entityType, entityId: previous.to.entityId },
        ],
        changedFields: ["relationship.deleted"],
      },
    };
  }

  const previous = readPlanningPreferences(sql);
  const next = validatePlanningPreferences({ ...previous, ...mutation.changes });
  if (canonicalStringify(previous) === canonicalStringify(next)) {
    return {
      applied: {
        mutation,
        changed: false,
        resourceType: "planning_preferences",
        resourceId: "planning_preferences",
        before: previous,
        after: previous,
      },
    };
  }
  sql.exec(
    `INSERT INTO system_state (namespace, payload, updated_at)
     VALUES ('planning_preferences', ?, ?)
     ON CONFLICT (namespace) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    JSON.stringify(next),
    at,
  );
  return {
    applied: {
      mutation,
      changed: true,
      resourceType: "planning_preferences",
      resourceId: "planning_preferences",
      before: previous,
      after: next,
    },
    planningChange: {
      triggerCode: "planning_preferences_changed",
      changedFields: ["planning_preferences"],
    },
  };
}

export function applyProposedMutations(sql: SqlExecutorLike, mutations: ProposedMutation[], at: string): AppliedMutationBatch {
  const applied: AppliedMutation[] = [];
  const planningChanges: PlanningChangeRequest[] = [];
  for (const mutation of mutations) {
    const outcome = applyOne(sql, mutation, at);
    applied.push(outcome.applied);
    if (outcome.planningChange) planningChanges.push(outcome.planningChange);
  }
  return { applied, planningChanges };
}

function pushEntityVersion(
  sql: SqlExecutorLike,
  versions: AIResourceVersionReference[],
  entityType: EntityType,
  id: string,
): void {
  const row = readEntityRow(sql, entityType, id);
  versions.push({
    resourceType: "entity",
    entityType,
    id,
    version: row?.updated_at ?? ABSENT_VERSION,
  });
}

export function captureMutationResourceVersions(
  sql: SqlExecutorLike,
  mutations: ProposedMutation[],
): AIResourceVersionReference[] {
  const versions: AIResourceVersionReference[] = [];
  for (const mutation of mutations) {
    if (mutation.type === "create_entity" || mutation.type === "update_entity" || mutation.type === "delete_entity") {
      const id = mutation.type === "create_entity" ? mutation.entity.id : mutation.entityId;
      pushEntityVersion(sql, versions, mutation.entityType, id);
      continue;
    }
    if (mutation.type === "create_relationship") {
      const relationship = mutation.relationship;
      const row = readRelationshipRow(sql, relationship.id);
      versions.push({ resourceType: "relationship", id: relationship.id, version: row?.created_at ?? ABSENT_VERSION });
      pushEntityVersion(sql, versions, relationship.from.entityType, relationship.from.entityId);
      pushEntityVersion(sql, versions, relationship.to.entityType, relationship.to.entityId);
      continue;
    }
    if (mutation.type === "delete_relationship") {
      const row = readRelationshipRow(sql, mutation.relationshipId);
      versions.push({ resourceType: "relationship", id: mutation.relationshipId, version: row?.created_at ?? ABSENT_VERSION });
      continue;
    }
    const row = planningPreferencesRow(sql);
    versions.push({
      resourceType: "planning_preferences",
      id: "planning_preferences",
      version: row?.updated_at ?? ABSENT_VERSION,
    });
  }

  const unique = new Map<string, AIResourceVersionReference>();
  for (const version of versions) {
    const key = `${version.resourceType}:${version.entityType ?? ""}:${version.id}`;
    if (!unique.has(key)) unique.set(key, version);
  }
  return [...unique.values()].sort((a, b) =>
    `${a.resourceType}:${a.entityType ?? ""}:${a.id}`.localeCompare(`${b.resourceType}:${b.entityType ?? ""}:${b.id}`),
  );
}

export function assertMutationResourceVersionsFresh(
  sql: SqlExecutorLike,
  versions: AIResourceVersionReference[],
): void {
  for (const reference of versions) {
    let current: string;
    if (reference.resourceType === "entity") {
      if (!reference.entityType) throw new AIContractError("Proposal entity version is invalid", "proposal_invalid", 409);
      current = readEntityRow(sql, reference.entityType, reference.id)?.updated_at ?? ABSENT_VERSION;
    } else if (reference.resourceType === "relationship") {
      current = readRelationshipRow(sql, reference.id)?.created_at ?? ABSENT_VERSION;
    } else {
      current = planningPreferencesRow(sql)?.updated_at ?? ABSENT_VERSION;
    }
    if (current !== reference.version) {
      throw new AIContractError("Proposal source state has changed", "proposal_stale", 409);
    }
  }
}

export function mergePlanningChanges(changes: PlanningChangeRequest[]): PlanningChangeRequest | null {
  if (changes.length === 0) return null;
  const triggerCode = [...new Set(changes.map((change) => change.triggerCode))].sort()[0]!;
  const affected = new Map<string, PlanningAffectedEntity>();
  const fields = new Set<string>();
  for (const change of changes) {
    for (const entity of change.affectedEntities ?? []) {
      affected.set(`${entity.entityType}:${entity.entityId}:${entity.occurrenceKey ?? ""}`, entity);
    }
    for (const field of change.changedFields ?? []) fields.add(field);
    fields.add(`trigger:${change.triggerCode}`);
  }
  return {
    triggerCode,
    affectedEntities: [...affected.values()].sort((a, b) =>
      `${a.entityType}:${a.entityId}:${a.occurrenceKey ?? ""}`.localeCompare(
        `${b.entityType}:${b.entityId}:${b.occurrenceKey ?? ""}`,
      ),
    ),
    changedFields: [...fields].sort(),
  };
}
