import { beforeEach, expect, it, vi } from "vitest";

const idFromName = vi.fn((name: string) => name);
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: () => ({ env: { LIFEOS_USERS: { idFromName, get: () => ({ fetch: async () => Response.json({ ok: true }) }) } } }),
}));
vi.mock("cloudflare:workers", () => ({ DurableObject: class {} }));

import { GET as data } from "@/app/api/data/route";
import { GET as calendarFeed } from "@/app/api/calendar-feed/route";
import { GET as upcoming } from "@/app/api/upcoming/events/route";
import { GET as todoDocument } from "@/app/api/todo-document/route";
import { deviceLinkResponse } from "@/worker/lifeos-device-link";

const request = (workspace: string) => new Request("https://lifeos.test/api", { headers: { "x-lifeos-workspace": workspace } });
beforeEach(() => idFromName.mockClear());

it("opens private data only with a device's own key", async () => {
  for (const route of [data, calendarFeed, upcoming, todoDocument]) {
    expect((await route(request("lifeos-shared-josh-todos-v1"))).status).toBe(400);
    expect(idFromName).not.toHaveBeenCalled();
    expect((await route(request("123e4567-e89b-12d3-a456-426614174000"))).status).toBe(200);
    idFromName.mockClear();
  }
});

it("pairs only a device's own workspace", async () => {
  const issue = vi.fn(async () => true);
  const env = { LIFEOS_DEVICE_LINKS: { idFromName, get: () => ({ issue }) } } as unknown as CloudflareEnv;
  const create = (workspace: string) => deviceLinkResponse(new Request("https://lifeos.test/api/device-link", {
    method: "POST", headers: { "content-type": "application/json", "x-lifeos-workspace": workspace },
    body: JSON.stringify({ action: "create", profile: "josh" }),
  }), env);
  expect((await create("lifeos-shared-joel-todos-v1")).status).toBe(400);
  expect((await create("123e4567-e89b-12d3-a456-426614174000")).status).toBe(200);
  expect(issue).toHaveBeenCalledTimes(1);
});
