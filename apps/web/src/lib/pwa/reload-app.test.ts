import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { REFRESH_SHELL_MESSAGE, reloadApp } from "./reload-app";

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
