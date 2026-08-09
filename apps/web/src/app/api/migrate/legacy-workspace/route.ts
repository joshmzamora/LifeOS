import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthenticatedUserId } from "@/server/auth-session";
import { handleLegacyMigrationRequest } from "@/server/lifeos-routing";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  const { env } = getCloudflareContext();
  return handleLegacyMigrationRequest(request, {
    getAuthenticatedUserId,
    resolveStub: (name: string) => env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(name)),
  });
}
