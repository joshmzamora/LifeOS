import { auth } from "@clerk/nextjs/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handleLegacyMigrationRequest } from "@/server/lifeos-routing";

export function POST(request: Request) {
  const { env } = getCloudflareContext();
  return handleLegacyMigrationRequest(request, {
    getAuthenticatedUserId: async () => {
      const { isAuthenticated, userId } = await auth({ acceptsToken: "session_token" });
      return isAuthenticated ? userId : null;
    },
    resolveStub: (name: string) => env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(name)),
  });
}
