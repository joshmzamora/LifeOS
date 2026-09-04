import { forwardWorkspaceRequest } from "@/server/workspace-forward";

const NAMESPACES = new Set(["gym", "academics", "preferences", "todos", "trackers", "upcoming"]);

function statePath(namespace: string): string | null {
  return NAMESPACES.has(namespace)
    ? `/personal-state/${encodeURIComponent(namespace)}`
    : null;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ namespace: string }> },
): Promise<Response> {
  const { namespace } = await params;
  const path = statePath(namespace);
  if (!path) return Response.json({ error: "Unknown personal state namespace" }, { status: 404 });
  return forwardWorkspaceRequest(request, path);
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ namespace: string }> },
): Promise<Response> {
  const { namespace } = await params;
  const path = statePath(namespace);
  if (!path) return Response.json({ error: "Unknown personal state namespace" }, { status: 404 });
  return forwardWorkspaceRequest(request, path);
}
