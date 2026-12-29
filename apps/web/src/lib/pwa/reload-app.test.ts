import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkOfflineApp, REFRESH_SHELL_MESSAGE, reloadApp } from "./reload-app";

const reload = vi.fn();
const postMessage = vi.fn<(message: string, ports: MessagePort[]) => void>();
const withWorker = (controller: unknown, onLine = true) => vi.stubGlobal("navigator", { onLine, serviceWorker: { controller } });

beforeEach(() => {
  reload.mockReset();
  postMessage.mockReset();
  vi.stubGlobal("window", { location: { reload } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("reloads only after the service worker has finished saving the current version", async () => {
  withWorker({ postMessage });
  const done = reloadApp();
  await Promise.resolve();
  expect(postMessage).toHaveBeenCalledWith(REFRESH_SHELL_MESSAGE, [expect.anything()]);
  expect(reload).not.toHaveBeenCalled();
  postMessage.mock.calls[0][1][0].postMessage("done");
  await done;
  expect(reload).toHaveBeenCalledOnce();
});

it("still reloads when the worker never answers", async () => {
  vi.useFakeTimers();
  withWorker({ postMessage });
  const done = reloadApp();
  await vi.advanceTimersByTimeAsync(8_000);
  await done;
  expect(reload).toHaveBeenCalledOnce();
});

it("reloads at once offline or without a service worker", async () => {
  withWorker(null);
  await reloadApp();
  withWorker({ postMessage }, false);
  await reloadApp();
  expect(reload).toHaveBeenCalledTimes(2);
  expect(postMessage).not.toHaveBeenCalled();
});

it("sends the message public/sw.js listens for", () => {
  expect(readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8")).toContain(`"${REFRESH_SHELL_MESSAGE}"`);
});

const chunk = "/_next/static/chunks/home.js";
function withSavedFiles(files: string[]) {
  const origin = "https://pod.test";
  vi.stubGlobal("location", { origin });
  const cache = {
    match: async (path: string) => {
      if (path === "/") return new Response("home", { headers: { "x-pod-build": "old" } });
      if (path === "/__pod/release/old") return Response.json({ files: [chunk] });
    },
    keys: async () => files.map(file => new Request(origin + file)),
  };
  vi.stubGlobal("caches", { has: async () => true, open: async () => cache });
}

it("doesn’t promise an offline launch until the service worker controls this page", async () => {
  withWorker(null);
  withSavedFiles([chunk]);
  expect(await checkOfflineApp()).toContain("Reopen Pod while online");
  expect(reload).not.toHaveBeenCalled();
});

it("checks exact local files even with no connection", async () => {
  withWorker({ postMessage }, false);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  withSavedFiles([chunk + "?old"]);
  expect(await checkOfflineApp()).toContain("Connect to save");
  withSavedFiles([chunk]);
  expect(await checkOfflineApp()).toContain("Pod can open offline");
  expect(fetch).not.toHaveBeenCalled();
  expect(postMessage).not.toHaveBeenCalled();
});

it("a missing file triggers repair even for the current build, without reloading", async () => {
  withWorker({ postMessage });
  withSavedFiles([]);
  vi.stubGlobal("fetch", async () => Response.json({ build: "old", files: [chunk] }));
  postMessage.mockImplementation((_message, [port]) => {
    withSavedFiles([chunk]);
    port.postMessage("done");
  });
  expect(await checkOfflineApp()).toContain("ready to open offline");
  expect(postMessage).toHaveBeenCalledOnce();
  expect(reload).not.toHaveBeenCalled();
});
