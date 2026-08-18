import { forwardWorkspaceRequest } from "@/server/workspace-forward";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return forwardWorkspaceRequest(request, `/notes/${encodeURIComponent(id)}`);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return forwardWorkspaceRequest(request, `/notes/${encodeURIComponent(id)}`);
}
