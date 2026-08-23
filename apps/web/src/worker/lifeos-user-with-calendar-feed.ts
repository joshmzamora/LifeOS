import { LifeOSUserWithPersonalState } from "./lifeos-user-with-personal-state";
import type { LifeOSCalendarFeed } from "./lifeos-calendar-feed";
import { WORKSPACE_ID_PATTERN } from "../lib/storage/workspace-identity";

interface CalendarFeedRow extends Record<string, SqlStorageValue> {
  token: string;
  profile_label: string;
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

function randomFeedToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

export class LifeOSUserWithCalendarFeed extends LifeOSUserWithPersonalState {
  private readonly calendarFeedStorage: DurableObjectStorage;
  private readonly calendarFeedEnv: CalendarFeedEnv;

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

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/calendar-feed") return this.handleCalendarFeed(request);
    return super.fetch(request);
  }
}
