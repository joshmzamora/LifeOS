import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({
  DurableObject: class { constructor(protected ctx: DurableObjectState, protected env: CloudflareEnv) {} },
}));
import { LifeOSCalendarFeed } from "./lifeos-calendar-feed";
import { LifeOSUserWithCalendarFeed } from "./lifeos-user-with-calendar-feed";

const WORKSPACE = "workspace_feed_12345";

function service() {
  const feeds = new Map<string, LifeOSCalendarFeed>();
  const db = new DatabaseSync(":memory:");
  const storage = {
    sql: { exec(query: string, ...args: (string | number)[]) {
      if (!args.length && query.includes(";")) { db.exec(query); return []; }
      return db.prepare(query).all(...args);
    } },
  };
  const configure = vi.fn(async () => undefined as Response | undefined);
  const env = {
    LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: (url: string) => user.fetch(new Request(url)) }) },
    LIFEOS_CALENDAR_FEEDS: {
      idFromName: (token: string) => token,
      get: (token: string) => ({
        async fetch(url: string, init?: RequestInit) {
          const override = init?.method === "PUT" ? await configure() : undefined;
          if (override) return override;
          if (!feeds.has(token)) {
            const values = new Map<string, unknown>();
            feeds.set(token, new LifeOSCalendarFeed({ storage: {
              get: async (key: string) => values.get(key),
              put: async (key: string, value: unknown) => { values.set(key, value); },
              delete: async (key: string) => values.delete(key),
            } } as unknown as DurableObjectState, env));
          }
          return feeds.get(token)!.fetch(new Request(url, init));
        },
      }),
    },
  } as unknown as CloudflareEnv;
  const user = new LifeOSUserWithCalendarFeed({ storage } as unknown as DurableObjectState, env);
  const request = async (method: string, regenerate = false) => {
    const response = await user.fetch(new Request("https://test/calendar-feed", {
      method, body: method === "POST" ? JSON.stringify({ workspaceId: WORKSPACE, profileLabel: "Josh", regenerate }) : undefined,
    }));
    return { status: response.status, body: await response.json() as { enabled?: boolean; token?: string } };
  };
  /** Tokens whose public link still returns the calendar. */
  const live = async () => {
    const tokens: string[] = [];
    for (const [token, feed] of feeds) {
      if ((await feed.fetch(new Request("https://lifeos.internal/calendar.ics"))).status === 200) tokens.push(token);
    }
    return tokens;
  };
  return { request, live, configure };
}

describe("private calendar link", () => {
  it("replaces the old link on regenerate and stops serving on disable", async () => {
    const { request, live } = service();
    const first = (await request("POST")).body.token;
    expect((await request("POST")).body.token).toBe(first);
    const second = (await request("POST", true)).body.token;
    expect(second).not.toBe(first);
    expect(await live()).toEqual([second]);
    expect((await request("DELETE")).body).toEqual({ enabled: false });
    expect(await live()).toEqual([]);
  });

  it("never leaves an untracked live link when two devices change it at once", async () => {
    const { request, live } = service();
    const created = await Promise.all([request("POST"), request("POST")]);
    expect(new Set(created.map((result) => result.body.token)).size).toBe(1);
    await Promise.all([request("POST", true), request("POST", true)]);
    expect(await live()).toEqual([(await request("GET")).body.token]);

    await Promise.all([request("POST", true), request("DELETE")]);
    const { body } = await request("GET");
    expect(await live()).toEqual(body.enabled ? [body.token] : []);
    await request("DELETE");
    expect(await live()).toEqual([]);
  });

  it("keeps working after one change fails", async () => {
    const { request, live, configure } = service();
    configure.mockResolvedValueOnce(new Response(null, { status: 500 }));
    const [failed, next] = await Promise.all([request("POST"), request("POST")]);
    expect(failed.status).toBe(502);
    expect(await live()).toEqual([next.body.token]);
  });
});
