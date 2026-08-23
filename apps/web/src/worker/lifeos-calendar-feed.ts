import type { LifeOSSnapshot } from "@lifeos/core";
import { DurableObject } from "cloudflare:workers";
import { renderLifeOSClassCalendar } from "../lib/integrations/calendar-feed/ics";
import { WORKSPACE_ID_PATTERN } from "../lib/storage/workspace-identity";

interface CalendarFeedConfig {
  workspaceId: string;
  profileLabel: string;
  updatedAt: string;
}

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

export class LifeOSCalendarFeed extends DurableObject<CloudflareEnv> {
  private readonly storage: DurableObjectStorage;
  private readonly bindings: CloudflareEnv;

  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.storage = state.storage;
    this.bindings = env;
  }

  private async readConfig(): Promise<CalendarFeedConfig | null> {
    const config = await this.storage.get<CalendarFeedConfig>("config");
    if (!config || !WORKSPACE_ID_PATTERN.test(config.workspaceId)) return null;
    const profileLabel = normalizeProfileLabel(config.profileLabel);
    if (!profileLabel) return null;
    return { ...config, profileLabel };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "PUT" && url.pathname === "/configure") {
      let payload: { workspaceId?: unknown; profileLabel?: unknown };
      try {
        payload = await request.json() as { workspaceId?: unknown; profileLabel?: unknown };
      } catch {
        return json({ error: "Invalid calendar feed configuration" }, 400);
      }
      const workspaceId = typeof payload.workspaceId === "string" ? payload.workspaceId : "";
      const profileLabel = normalizeProfileLabel(payload.profileLabel);
      if (!WORKSPACE_ID_PATTERN.test(workspaceId) || !profileLabel) {
        return json({ error: "Invalid calendar feed configuration" }, 400);
      }
      const config: CalendarFeedConfig = {
        workspaceId,
        profileLabel,
        updatedAt: new Date().toISOString(),
      };
      await this.storage.put("config", config);
      return json({ configured: true });
    }

    if (request.method === "DELETE" && url.pathname === "/configure") {
      await this.storage.delete("config");
      return json({ revoked: true });
    }

    if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/calendar.ics") {
      const config = await this.readConfig();
      if (!config) return new Response("Calendar feed not found", { status: 404 });

      const id = this.bindings.LIFEOS_USERS.idFromName(config.workspaceId);
      const response = await this.bindings.LIFEOS_USERS.get(id).fetch("https://lifeos.internal/snapshot");
      if (!response.ok) return new Response("Calendar feed unavailable", { status: 502 });
      const snapshot = await response.json() as LifeOSSnapshot;
      const calendar = renderLifeOSClassCalendar(snapshot, config.profileLabel);
      const fileLabel = config.profileLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "calendar";
      const headers = new Headers({
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": `inline; filename="lifeos-${fileLabel}.ics"`,
        "cache-control": "no-store, max-age=0",
        "x-content-type-options": "nosniff",
      });
      return request.method === "HEAD"
        ? new Response(null, { status: 200, headers })
        : new Response(calendar, { status: 200, headers });
    }

    return json({ error: "Not found" }, 404);
  }
}
