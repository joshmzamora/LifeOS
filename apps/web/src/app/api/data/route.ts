import { getCloudflareContext } from "@opennextjs/cloudflare";
import { authenticatedUserId } from "@/lib/auth";
import { handleDataRequest } from "@/server/lifeos-routing";

function dependencies(request: Request) {
  const { env } = getCloudflareContext();
  return {
    getAuthenticatedUserId: () => authenticatedUserId(request.headers),
    resolveStub: (name: string) => env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(name)),
  };
}

export function GET(request: Request) {
  return handleDataRequest(request, dependencies(request));
}

export function PUT(request: Request) {
  return handleDataRequest(request, dependencies(request));
}

export function DELETE(request: Request) {
  return handleDataRequest(request, dependencies(request));
}
