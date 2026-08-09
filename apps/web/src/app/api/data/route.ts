import { auth } from "@clerk/nextjs/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handleDataRequest } from "@/server/lifeos-routing";

function dependencies() {
  const { env } = getCloudflareContext();
  return {
    getAuthenticatedUserId: async () => {
      const { isAuthenticated, userId } = await auth({ acceptsToken: "session_token" });
      return isAuthenticated ? userId : null;
    },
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
