import { afterEach, describe, expect, it, vi } from "vitest";
import { getNotificationCoordination } from "./notification-client";

function memoryStorage(seed: Record<string, string> = {}) {
  const values = new Map(Object.entries(seed));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("notification coordination response handling", () => {
  it("reports an HTTP failure when the worker returns a non-JSON error page", async () => {
    const storage = memoryStorage({
      "lifeos.workspace": "workspace-one",
      "lifeos.notification-installation": "phone-1",
    });
    vi.stubGlobal("window", { localStorage: storage, location: { protocol: "https:" } });
    vi.stubGlobal("document", { cookie: "" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Bad gateway", { status: 502 })));

    await expect(getNotificationCoordination()).rejects.toThrow("Notification coordination failed (502).");
  });

  it("rejects a successful response that is not valid JSON", async () => {
    const storage = memoryStorage({
      "lifeos.workspace": "workspace-one",
      "lifeos.notification-installation": "phone-1",
    });
    vi.stubGlobal("window", { localStorage: storage, location: { protocol: "https:" } });
    vi.stubGlobal("document", { cookie: "" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok", { status: 200 })));

    await expect(getNotificationCoordination()).rejects.toThrow("Notification coordination returned an invalid response.");
  });
});
