const MAX_ICS_BYTES = 4 * 1024 * 1024;
const MAX_REDIRECTS = 3;

function allowedOutlookHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return [
    "outlook.office365.com",
    "outlook.office.com",
    "outlook.live.com",
    "outlook.com",
  ].some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

function normalizeUrl(raw: unknown): URL | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().replace(/^webcal:\/\//i, "https://");
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !allowedOutlookHost(url.hostname)) return null;
    url.username = "";
    url.password = "";
    return url;
  } catch {
    return null;
  }
}

async function fetchOutlookCalendar(initial: URL): Promise<Response> {
  let current = initial;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const response = await fetch(current.toString(), {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      headers: {
        accept: "text/calendar, text/plain;q=0.9, */*;q=0.1",
        "user-agent": "LifeOS Calendar Reader",
      },
      signal: AbortSignal.timeout(12_000),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || redirect === MAX_REDIRECTS) throw new Error("Outlook redirected the calendar too many times.");
      const next = new URL(location, current);
      if (next.protocol !== "https:" || !allowedOutlookHost(next.hostname)) {
        throw new Error("Outlook redirected the private calendar to an unsupported host.");
      }
      current = next;
      continue;
    }
    return response;
  }
  throw new Error("Could not read the Outlook calendar.");
}

export async function POST(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid Outlook calendar request." }, { status: 400 });
  }

  const rawUrl = payload && typeof payload === "object" && !Array.isArray(payload)
    ? (payload as { url?: unknown }).url
    : null;
  const url = normalizeUrl(rawUrl);
  if (!url) {
    return Response.json({ error: "Use the private ICS link from Outlook's Publish a calendar section." }, { status: 400 });
  }

  try {
    const response = await fetchOutlookCalendar(url);
    if (!response.ok) {
      return Response.json({ error: `Outlook returned ${response.status}. Re-copy the published ICS link and try again.` }, { status: 502 });
    }

    const contentLength = Number(response.headers.get("content-length") ?? 0);
    if (contentLength > MAX_ICS_BYTES) {
      return Response.json({ error: "That calendar feed is too large for LifeOS." }, { status: 413 });
    }

    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_ICS_BYTES) {
      return Response.json({ error: "That calendar feed is too large for LifeOS." }, { status: 413 });
    }
    if (!text.includes("BEGIN:VCALENDAR")) {
      return Response.json({ error: "Outlook did not return an ICS calendar. Re-copy the ICS link, not the HTML link." }, { status: 502 });
    }

    return new Response(text, {
      headers: {
        "cache-control": "no-store, private",
        "content-type": "text/calendar; charset=utf-8",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    const message = error instanceof Error && error.name === "TimeoutError"
      ? "Outlook took too long to return the private calendar."
      : error instanceof Error
        ? error.message
        : "Could not refresh the Outlook calendar.";
    return Response.json({ error: message }, { status: 502 });
  }
}