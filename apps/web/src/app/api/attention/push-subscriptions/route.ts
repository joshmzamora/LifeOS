import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthRuntimeStatus } from "@/lib/auth";
import { getAuthenticatedUserId } from "@/server/auth-session";
import { handleAttentionRequest } from "@/server/lifeos-routing";

export const dynamic = "force-dynamic";

function dependencies() {
  const { env } = getCloudflareContext();
  return {
    getAuthenticatedUserId,
    resolveStub: (name: string) => env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(name)),
  };
}

function unavailable(): Response | null {
  if (getAuthRuntimeStatus().coreConfigured) return null;
  return Response.json(
    { error: "Authentication is not configured" },
    { status: 503, headers: { "cache-control": "no-store" } },
  );
}

export function GET(request: Request) {
  return unavailable() ?? handleAttentionRequest(request, dependencies(), "/attention/push-subscriptions");
}

export function POST(request: Request) {
  return unavailable() ?? handleAttentionRequest(request, dependencies(), "/attention/push-subscriptions");
}

export function DELETE(request: Request) {
  return unavailable() ?? handleAttentionRequest(request, dependencies(), "/attention/push-subscriptions");
}
