import { LifeOSUserWithPersonalState } from "./lifeos-user-with-personal-state";
import type { LifeOSCalendarFeed } from "./lifeos-calendar-feed";
import type { UtdEventCandidate, UpcomingEventPriority } from "../lib/integrations/utd/localist";
import { calendarAvailability } from "../lib/planning/calendar-availability";
import { WORKSPACE_ID_PATTERN } from "../lib/storage/workspace-identity";

interface CalendarFeedRow extends Record<string, SqlStorageValue> {
  token: string;
  profile_label: string;
  updated_at: string;
}

interface UpcomingEventRow extends Record<string, SqlStorageValue> {
  external_id: string;
  payload: string;
  updated_at: string;
}

interface CalendarFeedRequest {
  workspaceId?: unknown;
  profileLabel?: unknown;
  regenerate?: unknown;
}

type CalendarFeedEnv = CloudflareEnv & {
  LIFEOS_CALENDAR_FEEDS: DurableObjectNamespace<LifeOSCalendarFeed>;
};

const UPCOMING_PRIORITIES = new Set<UpcomingEventPriority>(["must_attend", "high_value", "optional", "skip"]);

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function normalizeProfileLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/\s+/g, " ");
  return /^[A-Za-z0-9 ._-]{1,40}$/.test(normalized) ? normalized : null;
}

function compactText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, maxLength) : "";
}

function normalizeUpcomingEvent(value: unknown): UtdEventCandidate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const title = compactText(input.title, 220);
  const url = compactText(input.url, 1_200);
  const start = typeof input.start === "string" ? new Date(input.start) : new Date(Number.NaN);
  const parsedEnd = typeof input.end === "string" ? new Date(input.end) : new Date(Number.NaN);
  if (!title || !url || !Number.isFinite(start.getTime())) return null;
  const allDay = input.allDay === true;
  const end = Number.isFinite(parsedEnd.getTime()) && parsedEnd.getTime() > start.getTime()
    ? parsedEnd
    : new Date(start.getTime() + (allDay ? 24 : 1) * 60 * 60 * 1_000);
  const suppliedId = compactText(input.externalId, 300);
  const fallbackKey = `${url}|${title}|${start.toISOString()}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 240);
  const externalId = suppliedId || `ai:${fallbackKey}`;
  const sourceIds = Array.isArray(input.sourceIds)
    ? input.sourceIds.map((item) => compactText(item, 80)).filter(Boolean).slice(0, 12)
    : [];
  if (!sourceIds.includes("ai-discovery")) sourceIds.push("ai-discovery");
  const priority = UPCOMING_PRIORITIES.has(input.priority as UpcomingEventPriority)
    ? input.priority as UpcomingEventPriority
    : undefined;
  const location = compactText(input.location, 300);
  const organizer = compactText(input.organizer, 220);
  const description = compactText(input.description, 2_500);
  const priorityReason = compactText(input.priorityReason, 500);

  return {
    externalId,
    title,
    start: start.toISOString(),
    end: end.toISOString(),
    allDay,
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    ...(organizer ? { organizer } : {}),
    url,
    sourceIds,
    ...(priority ? { priority } : {}),
    ...(priorityReason ? { priorityReason } : {}),
    ingestionSource: "ai",
  };
}

function randomFeedToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

export class LifeOSUserWithCalendarFeed extends LifeOSUserWithPersonalState {
  private readonly calendarFeedStorage: DurableObjectStorage;
  private readonly calendarFeedEnv: CalendarFeedEnv;
  private calendarFeedChange: Promise<unknown> = Promise.resolve();

  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.calendarFeedStorage = state.storage;
    this.calendarFeedEnv = env as CalendarFeedEnv;
    state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS calendar_feed_config (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        token TEXT NOT NULL,
        profile_label TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS upcoming_event_candidates (
        external_id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  private readCalendarFeed(): CalendarFeedRow | null {
    const rows = this.calendarFeedStorage.sql.exec<CalendarFeedRow>(
      "SELECT token, profile_label, updated_at FROM calendar_feed_config WHERE singleton = 1 LIMIT 1",
    );
    for (const row of rows) return row;
    return null;
  }

  private saveCalendarFeed(token: string, profileLabel: string): CalendarFeedRow {
    const updatedAt = new Date().toISOString();
    this.calendarFeedStorage.sql.exec(
      `INSERT INTO calendar_feed_config (singleton, token, profile_label, updated_at)
       VALUES (1, ?, ?, ?)
       ON CONFLICT (singleton) DO UPDATE SET
         token = excluded.token,
         profile_label = excluded.profile_label,
         updated_at = excluded.updated_at`,
      token,
      profileLabel,
      updatedAt,
    );
    return { token, profile_label: profileLabel, updated_at: updatedAt };
  }

  private clearCalendarFeed(): void {
    this.calendarFeedStorage.sql.exec("DELETE FROM calendar_feed_config WHERE singleton = 1");
  }

  private publicCalendarFeed(row: CalendarFeedRow | null): unknown {
    if (!row) return { enabled: false };
    return {
      enabled: true,
      token: row.token,
      profileLabel: row.profile_label,
      updatedAt: row.updated_at,
    };
  }

  private feedStub(token: string): DurableObjectStub<LifeOSCalendarFeed> {
    const id = this.calendarFeedEnv.LIFEOS_CALENDAR_FEEDS.idFromName(token);
    return this.calendarFeedEnv.LIFEOS_CALENDAR_FEEDS.get(id);
  }

  private async configureFeedAlias(token: string, workspaceId: string, profileLabel: string): Promise<void> {
    const response = await this.feedStub(token).fetch("https://lifeos.internal/configure", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workspaceId, profileLabel }),
    });
    if (!response.ok) throw new Error(`Calendar feed setup failed with ${response.status}.`);
  }

  private async revokeFeedAlias(token: string): Promise<void> {
    const response = await this.feedStub(token).fetch("https://lifeos.internal/configure", { method: "DELETE" });
    if (!response.ok) throw new Error(`Calendar feed revoke failed with ${response.status}.`);
  }

  private async handleCalendarFeed(request: Request): Promise<Response> {
    if (request.method === "GET") return json(this.publicCalendarFeed(this.readCalendarFeed()));

    if (request.method === "DELETE") {
      const current = this.readCalendarFeed();
      if (!current) return json({ enabled: false });
      try {
        await this.revokeFeedAlias(current.token);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Calendar feed could not be revoked." }, 502);
      }
      this.clearCalendarFeed();
      return json({ enabled: false });
    }

    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

    let payload: CalendarFeedRequest;
    try {
      payload = await request.json() as CalendarFeedRequest;
    } catch {
      return json({ error: "Invalid calendar feed request" }, 400);
    }
    const workspaceId = typeof payload.workspaceId === "string" ? payload.workspaceId : "";
    const profileLabel = normalizeProfileLabel(payload.profileLabel);
    const regenerate = payload.regenerate === true;
    if (!WORKSPACE_ID_PATTERN.test(workspaceId) || !profileLabel) {
      return json({ error: "A valid workspace and profile are required" }, 400);
    }

    const current = this.readCalendarFeed();
    if (regenerate && current) {
      try {
        await this.revokeFeedAlias(current.token);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Old calendar feed could not be revoked." }, 502);
      }
      this.clearCalendarFeed();
    }

    const token = regenerate || !current ? randomFeedToken() : current.token;
    try {
      await this.configureFeedAlias(token, workspaceId, profileLabel);
    } catch (error) {
      if (regenerate || !current) this.clearCalendarFeed();
      return json({ error: error instanceof Error ? error.message : "Calendar feed could not be configured." }, 502);
    }

    return json(this.publicCalendarFeed(this.saveCalendarFeed(token, profileLabel)));
  }

  private readUpcomingEvents(): UtdEventCandidate[] {
    const rows = this.calendarFeedStorage.sql.exec<UpcomingEventRow>(
      "SELECT external_id, payload, updated_at FROM upcoming_event_candidates ORDER BY updated_at DESC",
    );
    const events: UtdEventCandidate[] = [];
    for (const row of rows) {
      try {
        const event = normalizeUpcomingEvent(JSON.parse(row.payload));
        if (event) events.push(event);
      } catch {
        // Ignore malformed legacy rows rather than breaking the discovery calendar.
      }
    }
    return events.sort((left, right) => left.start.localeCompare(right.start));
  }

  private saveUpcomingEvent(event: UtdEventCandidate): void {
    const updatedAt = new Date().toISOString();
    this.calendarFeedStorage.sql.exec(
      `INSERT INTO upcoming_event_candidates (external_id, payload, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (external_id) DO UPDATE SET
         payload = excluded.payload,
         updated_at = excluded.updated_at`,
      event.externalId,
      JSON.stringify(event),
      updatedAt,
    );
  }

  private async handleUpcomingEvents(request: Request): Promise<Response> {
    if (request.method === "GET") return json({ events: this.readUpcomingEvents() });

    if (request.method === "DELETE") {
      const externalId = new URL(request.url).searchParams.get("externalId")?.trim();
      if (!externalId) return json({ error: "externalId is required" }, 400);
      this.calendarFeedStorage.sql.exec("DELETE FROM upcoming_event_candidates WHERE external_id = ?", externalId);
      return json({ ok: true, externalId });
    }

    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return json({ error: "Invalid Upcoming event request" }, 400);
    }
    const objectPayload = payload && typeof payload === "object" && !Array.isArray(payload) ? payload as Record<string, unknown> : null;
    const inputs = objectPayload && Array.isArray(objectPayload.events)
      ? objectPayload.events
      : objectPayload && objectPayload.event
        ? [objectPayload.event]
        : Array.isArray(payload)
          ? payload
          : [payload];
    if (inputs.length === 0 || inputs.length > 100) return json({ error: "Provide between 1 and 100 events" }, 400);
    const normalized = inputs.map(normalizeUpcomingEvent);
    if (normalized.some((event) => !event)) {
      return json({ error: "Each event needs a title, valid start time, and official source URL" }, 400);
    }
    const events = normalized as UtdEventCandidate[];
    for (const event of events) this.saveUpcomingEvent(event);
    return json({ events, stored: events.length }, 201);
  }

  private async handleCalendarAvailability(request: Request): Promise<Response> {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
    let payload: Record<string, unknown>;
    try {
      const value = await request.json();
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
      payload = value as Record<string, unknown>;
    } catch {
      return json({ error: "Invalid availability request" }, 400);
    }

    const start = compactText(payload.start, 80);
    const end = compactText(payload.end, 80);
    const excludeEventId = compactText(payload.excludeEventId, 120) || undefined;
    try {
      return json(calendarAvailability(this.getSnapshot(), start, end, { excludeEventId }));
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Invalid availability range" }, 400);
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/calendar-feed") {
      // A change waits on another object, so two could interleave and leave a live
      // link that no longer has a saved token to revoke. Run them one at a time.
      const change = this.calendarFeedChange.then(() => this.handleCalendarFeed(request));
      this.calendarFeedChange = change.catch(() => undefined);
      return change;
    }
    if (url.pathname === "/upcoming-events") return this.handleUpcomingEvents(request);
    if (url.pathname === "/calendar-availability") return this.handleCalendarAvailability(request);
    return super.fetch(request);
  }
}
