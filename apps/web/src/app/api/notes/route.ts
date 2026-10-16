import { forwardWorkspaceRequest } from "@/server/workspace-forward";

export function GET(request: Request): Promise<Response> {
  return forwardWorkspaceRequest(request, "/notes");
}
