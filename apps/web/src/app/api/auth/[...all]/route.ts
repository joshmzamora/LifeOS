import { getAuth, getAuthRuntimeStatus } from "@/lib/auth";

export const dynamic = "force-dynamic";

function unavailable(): Response {
  return Response.json(
    { error: "Authentication is not configured" },
    { status: 503, headers: { "cache-control": "no-store" } },
  );
}

function handle(request: Request) {
  if (!getAuthRuntimeStatus().coreConfigured) return unavailable();
  return getAuth().handler(request);
}

export function GET(request: Request) {
  return handle(request);
}

export function POST(request: Request) {
  return handle(request);
}
