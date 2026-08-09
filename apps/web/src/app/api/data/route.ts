import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthenticatedUserId } from "@/server/auth-session";
import { handleDataRequest } from "@/server/lifeos-routing";

export const dynamic = "force-dynamic";

function dependencies() {
  const { env } = getCloudflareContext();
  return {
    getAuthenticatedUserId,
    resolveStub: (name: string) => env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(name)),
  };
}

export function GET(request: Request) {
  return handleDataRequest(request, dependencies());
}

export function PUT(request: Request) {
  return handleDataRequest(request, dependencies());
}

export function DELETE(request: Request) {
  return handleDataRequest(request, dependencies());
}
