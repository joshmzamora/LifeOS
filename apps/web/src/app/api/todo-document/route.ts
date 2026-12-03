import { forwardWorkspaceRequest } from "@/server/workspace-forward";

export function GET(request: Request) {
  const revision = new URL(request.url).searchParams.get("revision");
  return forwardWorkspaceRequest(request, revision && /^\d+$/.test(revision)
    ? `/todo-document?revision=${revision}` : "/todo-document");
}

export function POST(request: Request) {
  return forwardWorkspaceRequest(request, new URL(request.url).searchParams.get("import") === "task-lists"
    ? "/todo-document?import=task-lists" : "/todo-document");
}
