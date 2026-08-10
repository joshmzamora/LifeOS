import { forwardWorkspaceRequest } from "@/server/workspace-forward";

export function POST(request: Request): Promise<Response> {
  return forwardWorkspaceRequest(request, "/notification-coordination");
}
