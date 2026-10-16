/**
 * Cloudflare entrypoint for OpenNext and workspace Durable Objects; preserve routing and bindings.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
// The OpenNext worker is generated at build time.
// @ts-expect-error Generated module is not present before the Cloudflare build.
import handler from "./.open-next/worker.js";
import type { LifeOSCalendarFeed } from "./src/worker/lifeos-calendar-feed";
import { LEGACY_TODO_IMPORT_HEADER, TODO_SOURCE_WORKSPACE_HEADER, profileTodoRoute } from "./src/lib/storage/profile-todos-routing";

export { LifeOSCalendarFeed } from "./src/worker/lifeos-calendar-feed";
export { LifeOSUserWithSharedTodos as LifeOSUser } from "./src/worker/lifeos-user-with-shared-todos";

interface WorkersAiBinding {
  run(
    model: string,
    input: Record<string, unknown>,
    options?: { returnRawResponse?: boolean },
  ): Promise<unknown>;
}

type LifeOSWorkerEnv = CloudflareEnv & {
  AI?: WorkersAiBinding;
  LIFEOS_CALENDAR_FEEDS: DurableObjectNamespace<LifeOSCalendarFeed>;
};

const REMOTE_NEURAL_VOICE_MODEL = "@cf/deepgram/aura-2-en";
const REMOTE_NEURAL_SPEAKERS: Record<string, string> = {
  af_heart: "luna",
  af_bella: "aurora",
  af_nicole: "athena",
  am_michael: "apollo",
  am_fenrir: "orion",
};
const CALENDAR_FEED_PATH = /^\/calendar\/([a-f0-9]{64})\.ics$/;

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

async function neuralVoiceResponse(request: Request, env: LifeOSWorkerEnv): Promise<Response> {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return jsonError("Cross-site neural voice requests are not allowed.", 403);
  }

  if (request.method === "HEAD") {
    if (!env.AI) return jsonError("Neural voice service is not configured.", 503);
    return new Response(null, {
      status: 204,
      headers: { "cache-control": "no-store" },
    });
  }

  if (request.method !== "POST") return jsonError("Method not allowed.", 405);
  if (!env.AI) return jsonError("Neural voice service is not configured.", 503);

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError("Invalid neural voice request.", 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonError("Invalid neural voice request.", 400);
  }

  const body = payload as { text?: unknown; voice?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const voice = typeof body.voice === "string" ? body.voice : "af_heart";
  if (!text) return jsonError("Voice text is required.", 400);
  if (text.length > 1_600) return jsonError("Voice text is too long.", 413);

  const speaker = REMOTE_NEURAL_SPEAKERS[voice] ?? REMOTE_NEURAL_SPEAKERS.af_heart;
  try {
    const result = await env.AI.run(
      REMOTE_NEURAL_VOICE_MODEL,
      {
        text,
        speaker,
        encoding: "mp3",
      },
      { returnRawResponse: true },
    );
    if (!(result instanceof Response)) return jsonError("Neural voice returned an invalid response.", 502);
    if (!result.ok) return jsonError(`Neural voice failed with status ${result.status}.`, 502);

    const headers = new Headers(result.headers);
    if (!headers.has("content-type")) headers.set("content-type", "audio/mpeg");
    headers.set("cache-control", "private, no-store");
    return new Response(result.body, { status: 200, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Neural voice generation failed.";
    return jsonError(message, 502);
  }
}

async function calendarFeedResponse(request: Request, env: LifeOSWorkerEnv, token: string): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return jsonError("Method not allowed.", 405);
  const id = env.LIFEOS_CALENDAR_FEEDS.idFromName(token);
  return env.LIFEOS_CALENDAR_FEEDS.get(id).fetch("https://lifeos.internal/calendar.ics", {
    method: request.method,
  });
}

export default {
  async fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/shared-todos/live") {
      const route = profileTodoRoute(request, true);
      if (!route) return jsonError("A valid profile workspace is required.", 400);
      const id = env.LIFEOS_USERS.idFromName(route.workspaceId);
      const internal = new Request("https://lifeos.internal/shared-todos/live", request);
      internal.headers.delete(LEGACY_TODO_IMPORT_HEADER);
      internal.headers.delete(TODO_SOURCE_WORKSPACE_HEADER);
      if (route.sourceWorkspaceId) internal.headers.set(TODO_SOURCE_WORKSPACE_HEADER, route.sourceWorkspaceId);
      return env.LIFEOS_USERS.get(id).fetch(internal);
    }
    if (url.pathname === "/api/neural-voice") {
      return neuralVoiceResponse(request, env as LifeOSWorkerEnv);
    }
    const calendarFeed = CALENDAR_FEED_PATH.exec(url.pathname);
    if (calendarFeed) {
      return calendarFeedResponse(request, env as LifeOSWorkerEnv, calendarFeed[1]);
    }
    return handler.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<CloudflareEnv>;
