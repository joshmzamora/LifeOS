import { getCloudflareContext } from "@opennextjs/cloudflare";
import { loadDallasFeed, type DallasFeed } from "@/lib/events/dallas-feed";
import { EVENTS_OBJECT, EVENTS_PATH } from "@/worker/events-store";

/** One stored copy serves everyone. Without the Worker (next dev), ask the sources directly. */
async function sharedFeed(): Promise<DallasFeed> {
  try {
    const { env } = getCloudflareContext();
    const response = await env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(EVENTS_OBJECT)).fetch(`https://lifeos.internal${EVENTS_PATH}`);
    if (response.ok) return await response.json() as DallasFeed;
  } catch { /* Fall through to the sources. */ }
  return loadDallasFeed();
}

export async function GET(): Promise<Response> {
  const feed = await sharedFeed();
  return Response.json(feed, { headers: { "cache-control": feed.incomplete ? "public, max-age=30" : "public, max-age=300" } });
}
