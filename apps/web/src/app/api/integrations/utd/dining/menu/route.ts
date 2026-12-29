import { getCloudflareContext } from "@opennextjs/cloudflare";
import { loadDiningMenu, unavailableMenu, type DiningMenuBody } from "@/lib/integrations/utd/dining-menu";
import { DHW_LOCATION_ID } from "@/lib/integrations/utd/client-view-cache";
import { DINING_MENU_OBJECT, DINING_MENU_PATH, isStoredMenuDay } from "@/worker/dining-menu-store";

const RETRY_SOON = "public, max-age=20, s-maxage=30, stale-while-revalidate=90";

function validDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`));
}

function localDateInDallas(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

/** One stored copy serves everyone, and only it asks the provider, which refuses the app when asked too often.
 * Without the Worker (next dev), ask the provider directly. */
async function sharedMenu(locationId: string, date: string): Promise<DiningMenuBody> {
  try {
    const { env } = getCloudflareContext();
    const stub = env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(DINING_MENU_OBJECT));
    const response = await stub.fetch(`https://lifeos.internal${DINING_MENU_PATH}?${new URLSearchParams({ locationId, date })}`);
    if (response.ok) return await response.json() as DiningMenuBody;
  } catch { /* The store is unreachable. */ }
  return process.env.NODE_ENV === "production" ? unavailableMenu() : loadDiningMenu(locationId, date);
}

export async function GET(request: Request): Promise<Response> {
  const requestUrl = new URL(request.url);
  const locationId = requestUrl.searchParams.get("locationId")?.trim() ?? "";
  const requestedDate = requestUrl.searchParams.get("date")?.trim() || localDateInDallas();

  if (locationId !== DHW_LOCATION_ID) {
    return Response.json({ error: "Only Dining Hall West has a menu here." }, { status: 400 });
  }
  if (!validDate(requestedDate)) {
    return Response.json({ error: "date must use YYYY-MM-DD." }, { status: 400 });
  }

  // Nothing is posted that far away, so there is nothing to ask for.
  if (!isStoredMenuDay(requestedDate)) return Response.json({ ...unavailableMenu(), unavailable: false, message: undefined, date: requestedDate });

  const menu = await sharedMenu(locationId, requestedDate);
  return Response.json(menu, {
    headers: { "cache-control": menu.unavailable || menu.incomplete ? RETRY_SOON : "public, max-age=120, s-maxage=300, stale-while-revalidate=900" },
  });
}
