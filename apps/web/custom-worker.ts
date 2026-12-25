/**
 * Cloudflare entrypoint for OpenNext and workspace Durable Objects; preserve routing and bindings.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
// The OpenNext worker is generated at build time.
// @ts-expect-error Generated module is not present before the Cloudflare build.
import handler from "./.open-next/worker.js";
import type { LifeOSCalendarFeed } from "./src/worker/lifeos-calendar-feed";
import { LEGACY_TODO_IMPORT_HEADER, TODO_SOURCE_WORKSPACE_HEADER, profileTodoRoute } from "./src/lib/storage/profile-todos-routing";
import { suiteRoute } from "./src/lib/storage/shared-suite";
import { SESSION_HASH_HEADER, sessionHeaders } from "./src/server/profile-lock-session";
import { profileLockResponse, refuseForeignPage } from "./src/worker/profile-lock-http";
import { choreStickerResponse } from "./src/worker/chore-sticker-page";
import { deviceLinkResponse } from "./src/worker/lifeos-device-link";
export { LifeOSDeviceLink } from "./src/worker/lifeos-device-link";
export { LifeOSCalendarFeed } from "./src/worker/lifeos-calendar-feed";
export { LifeOSUserWithSharedSuite as LifeOSUser } from "./src/worker/lifeos-user-with-shared-suite";

type LifeOSWorkerEnv = CloudflareEnv & {
  LIFEOS_CALENDAR_FEEDS: DurableObjectNamespace<LifeOSCalendarFeed>;
};

const CALENDAR_FEED_PATH = /^\/calendar\/([a-f0-9]{64})\.ics$/;

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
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
    // For the iPhone checks (public/lab): the exact time, which two phones follow.
    if (url.pathname === "/lab/hello") return Response.json({ now: Date.now() }, { headers: { "cache-control": "no-store" } });
    const foreign = refuseForeignPage(request);
    if (foreign) return foreign;
    if (url.pathname === "/api/profile-lock") return profileLockResponse(request, env);
    if (url.pathname === "/api/device-link") return deviceLinkResponse(request, env);
    const sticker = await choreStickerResponse(request, env);
    if (sticker) return sticker;
    if (url.pathname === "/api/shared-suite/live") {
      const route = suiteRoute(request, true);
      if (!route) return jsonError("A valid suite profile is required.", 400);
      const id = env.LIFEOS_USERS.idFromName(route.workspaceId);
      return env.LIFEOS_USERS.get(id).fetch("https://lifeos.internal/shared-suite/live", request);
    }
    if (url.pathname === "/api/shared-todos/live") {
      const route = profileTodoRoute(request, true);
      if (!route) return jsonError("A valid profile workspace is required.", 400);
      const id = env.LIFEOS_USERS.idFromName(route.workspaceId);
      const internal = new Request("https://lifeos.internal/shared-todos/live", request);
      internal.headers.delete(LEGACY_TODO_IMPORT_HEADER);
      internal.headers.delete(TODO_SOURCE_WORKSPACE_HEADER);
      internal.headers.delete(SESSION_HASH_HEADER);
      internal.headers.delete("cookie");
      for (const [name, value] of Object.entries(await sessionHeaders(request, url.searchParams.get("profile")))) internal.headers.set(name, value);
      if (route.sourceWorkspaceId) internal.headers.set(TODO_SOURCE_WORKSPACE_HEADER, route.sourceWorkspaceId);
      return env.LIFEOS_USERS.get(id).fetch(internal);
    }
    const calendarFeed = CALENDAR_FEED_PATH.exec(url.pathname);
    if (calendarFeed) {
      return calendarFeedResponse(request, env as LifeOSWorkerEnv, calendarFeed[1]);
    }
    return handler.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<CloudflareEnv>;
