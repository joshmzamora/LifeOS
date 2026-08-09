import { getCloudflareContext } from "@opennextjs/cloudflare";
import { authenticatedUserId } from "@/lib/auth";
import { handleLegacyMigrationRequest } from "@/server/lifeos-routing";

export function POST(request: Request) {
  const { env } = getCloudflareContext();
  return handleLegacyMigrationRequest(request, {
    getAuthenticatedUserId: () => authenticatedUserId(request.headers),
    resolveStub: (name: string) => env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(name)),
  });
}
