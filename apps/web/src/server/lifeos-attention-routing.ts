import {
  canonicalLifeOSUserName,
  OWNER_SCHEME,
  OWNER_SCHEME_HEADER,
  OWNER_SUBJECT_HEADER,
  type RouteDependencies,
} from "./lifeos-routing";

export type AttentionRoutePath = "/attention" | "/attention/preferences" | "/attention/subscriptions";

function internalHeaders(userId: string): Headers {
  const headers = new Headers();
  headers.set("content-type", "application/json");
  headers.set(OWNER_SCHEME_HEADER, OWNER_SCHEME);
  headers.set(OWNER_SUBJECT_HEADER, userId);
  return headers;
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
  for (const key of ["includeResolved", "limit"]) {
    const value = source.searchParams.get(key);
    if (value) internal.searchParams.set(key, value);
  }
  return stub.fetch(internal, {
    method: request.method,
    headers: internalHeaders(userId),
    body: request.method === "GET" ? undefined : await request.text(),
  });
}
