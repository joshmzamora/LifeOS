import { forwardWorkspaceRequest } from "@/server/workspace-forward";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return forwardWorkspaceRequest(request, `/change-sets/${encodeURIComponent(id)}/undo`);
}
