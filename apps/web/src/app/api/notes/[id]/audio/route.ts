import { forwardWorkspaceRequest } from "@/server/workspace-forward";

async function noteAudioPath(params: Promise<{ id: string }>): Promise<string> {
  const { id } = await params;
  return `/notes/${encodeURIComponent(id)}/audio`;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return forwardWorkspaceRequest(request, await noteAudioPath(params));
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return forwardWorkspaceRequest(request, await noteAudioPath(params));
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return forwardWorkspaceRequest(request, await noteAudioPath(params));
}
