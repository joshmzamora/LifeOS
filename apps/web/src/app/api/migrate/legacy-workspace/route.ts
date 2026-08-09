import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthRuntimeStatus } from "@/lib/auth";
import { getAuthenticatedUserId } from "@/server/auth-session";
import { handleLegacyMigrationRequest } from "@/server/lifeos-routing";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  if (!getAuthRuntimeStatus().coreConfigured) {
    return Response.json(
      { error: "Authentication is not configured" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }

  const { env } = getCloudflareContext();
  return handleLegacyMigrationRequest(request, {
    getAuthenticatedUserId,
    resolveStub: (name: string) => env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(name)),
  });
}
