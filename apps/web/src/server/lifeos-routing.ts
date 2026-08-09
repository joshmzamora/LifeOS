export const LEGACY_WORKSPACE_PATTERN = /^[a-zA-Z0-9_-]{20,64}$/;
export const OWNER_SCHEME = "better-auth-user";
export const OWNER_SCHEME_HEADER = "x-lifeos-owner-scheme";
export const OWNER_SUBJECT_HEADER = "x-lifeos-owner-subject";

export interface StubLike {
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
}

export interface RouteDependencies {
  getAuthenticatedUserId(request: Request): Promise<string | null>;
  resolveStub(name: string): StubLike;
}

export type AIRoutePath = "/ai/context" | "/ai/tool" | "/ai/proposals" | "/ai/generate";
export type AttentionRoutePath =
  | "/attention"
  | "/attention/preferences"
  | "/attention/push-subscriptions";

export function canonicalLifeOSUserName(userId: string): string {
  return `lifeos:user:v1:${userId}`;
}

function internalHeaders(userId: string): Headers {
  const headers = new Headers();
  headers.set("content-type", "application/json");
  headers.set(OWNER_SCHEME_HEADER, OWNER_SCHEME);
  headers.set(OWNER_SUBJECT_HEADER, userId);
  return headers;
}

export async function handleDataRequest(request: Request, deps: RouteDependencies): Promise<Response> {
  const userId = await deps.getAuthenticatedUserId(request);
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const stub = deps.resolveStub(canonicalLifeOSUserName(userId));
  return stub.fetch("https://lifeos.internal/data", {
    method: request.method,
    headers: internalHeaders(userId),
    body: request.method === "GET" ? undefined : await request.text(),
  });
}

export async function handlePlanRequest(request: Request, deps: RouteDependencies): Promise<Response> {
  const userId = await deps.getAuthenticatedUserId(request);
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const stub = deps.resolveStub(canonicalLifeOSUserName(userId));
  return stub.fetch("https://lifeos.internal/plan", {
    method: request.method,
    headers: internalHeaders(userId),
    body: request.method === "GET" ? undefined : await request.text(),
  });
}

export async function handleExecutionRequest(request: Request, deps: RouteDependencies): Promise<Response> {
  const userId = await deps.getAuthenticatedUserId(request);
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const stub = deps.resolveStub(canonicalLifeOSUserName(userId));
  return stub.fetch("https://lifeos.internal/execution", {
    method: request.method,
    headers: internalHeaders(userId),
    body: request.method === "GET" ? undefined : await request.text(),
  });
}

export async function handleAIRequest(
  request: Request,
  deps: RouteDependencies,
  path: AIRoutePath,
): Promise<Response> {
  const userId = await deps.getAuthenticatedUserId(request);
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const stub = deps.resolveStub(canonicalLifeOSUserName(userId));
  const source = new URL(request.url);
  const internal = new URL(`https://lifeos.internal${path}`);
  if (path === "/ai/proposals" && request.method === "GET") {
    const proposalId = source.searchParams.get("proposalId");
    const limit = source.searchParams.get("limit");
    if (proposalId) internal.searchParams.set("proposalId", proposalId);
    if (limit) internal.searchParams.set("limit", limit);
  }
  return stub.fetch(internal, {
    method: request.method,
    headers: internalHeaders(userId),
    body: request.method === "GET" ? undefined : await request.text(),
  });
}

export async function handleAttentionRequest(
  request: Request,
  deps: RouteDependencies,
  path: AttentionRoutePath,
): Promise<Response> {
  const userId = await deps.getAuthenticatedUserId(request);
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const stub = deps.resolveStub(canonicalLifeOSUserName(userId));
  const source = new URL(request.url);
  const internal = new URL(`https://lifeos.internal${path}`);
  if (path === "/attention" && request.method === "GET") {
    const includeResolved = source.searchParams.get("includeResolved");
    const limit = source.searchParams.get("limit");
    if (includeResolved) internal.searchParams.set("includeResolved", includeResolved);
    if (limit) internal.searchParams.set("limit", limit);
  }
  return stub.fetch(internal, {
    method: request.method,
    headers: internalHeaders(userId),
    body: request.method === "GET" ? undefined : await request.text(),
  });
}

interface MigrationClaimResponse {
  status: "claimed" | "migrated";
  payload?: unknown;
}

export async function handleLegacyMigrationRequest(
  request: Request,
  deps: RouteDependencies,
): Promise<Response> {
  const userId = await deps.getAuthenticatedUserId(request);
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  let body: { workspaceId?: unknown };
  try {
    body = (await request.json()) as { workspaceId?: unknown };
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (typeof body.workspaceId !== "string" || !LEGACY_WORKSPACE_PATTERN.test(body.workspaceId)) {
    return Response.json({ error: "A valid legacy workspace key is required" }, { status: 400 });
  }

  const workspaceId = body.workspaceId;
  const headers = internalHeaders(userId);
  const source = deps.resolveStub(workspaceId);
  const target = deps.resolveStub(canonicalLifeOSUserName(userId));

  const claimResponse = await source.fetch("https://lifeos.internal/migration/claim", {
    method: "POST",
    headers,
    body: JSON.stringify({ workspaceId }),
  });
  if (!claimResponse.ok) return claimResponse;

  const claim = (await claimResponse.json()) as MigrationClaimResponse;
  if (claim.status === "migrated") {
    return Response.json({ status: "already_migrated" });
  }
  if (claim.payload === undefined) {
    return Response.json({ error: "Legacy migration payload is missing" }, { status: 500 });
  }

  const importResponse = await target.fetch("https://lifeos.internal/migration/import", {
    method: "POST",
    headers,
    body: JSON.stringify({ workspaceId, payload: claim.payload }),
  });
  if (!importResponse.ok) return importResponse;

  const imported = (await importResponse.json()) as { status: "migrated" | "already_migrated" };
  const finalizeResponse = await source.fetch("https://lifeos.internal/migration/finalize", {
    method: "POST",
    headers,
    body: JSON.stringify({ workspaceId }),
  });
  if (!finalizeResponse.ok) return finalizeResponse;

  return Response.json({ status: imported.status });
}