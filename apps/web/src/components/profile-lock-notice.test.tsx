// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LockEndedBanner, LockStartingBanner } from "./profile-lock-notice";
import { confirmStart, stopLock } from "@/lib/profile-lock/profile-lock-client";
import { forgetTodoSnapshots } from "@/lib/todos/todo-local-store";

const text = async (element: Parameters<ReturnType<typeof createRoot>["render"]>[0]) => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(element));
  const shown = host.textContent;
  await act(async () => { host.querySelector("button")?.click(); });
  const after = host.textContent;
  await act(async () => root.unmount());
  return [shown, after];
};
const answer = (body: object) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(body)));
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  document.documentElement.dataset.lifeosProfile = "josh";
});
afterEach(() => vi.unstubAllGlobals());

it("says once that a lock was stopped, but not to the device that stopped it", async () => {
  const banner = (at: number) => createElement(LockEndedBanner, { ended: { how: "cancelled" as const, on: "Mac", at } });
  const [shown, after] = await text(banner(1000));
  expect(shown).toContain("Someone stopped the lock on Josh’s To Do, from: Mac. Anyone with Pod’s link can open it.");
  expect(after).toBe("");
  expect((await text(banner(1000)))[0]).toBe("");
  answer({ endedAt: 2000 });
  await stopLock();
  expect((await text(banner(2000)))[0]).toBe("");
});

it("tells a lock set up here from another one that replaced it", async () => {
  const banner = (startsAt: number) => createElement(LockStartingBanner, { notice: { startsAt, askedOn: "iPhone" } });
  expect((await text(banner(1000)))[0]).toMatch(/^Josh’s To Do locks/);
  answer({ startsAt: 5000 });
  await confirmStart({ code: "x", draft: "y" });
  expect((await text(banner(5000)))[0]).toMatch(/^Josh’s To Do locks/);
  expect((await text(banner(6000)))[0]).toMatch(/^This isn’t the lock you set up here\. Josh’s To Do locks/);
});

it("takes every saved copy of this person's list off the device, and no waiting change or other person's", () => {
  const [cache, queued] = ["lifeos.shared-josh-todos.cache.v1", "lifeos.shared-josh-todos.op.v1:a"];
  const mine = ["lifeos.profile-state.josh.v1:", "lifeos.profile-state.josh.linked.11111111-1111:", ""];
  for (const scope of [...mine, "lifeos.profile-state.joel.v1:"]) for (const key of [cache, queued]) localStorage.setItem(scope + key, "x");
  forgetTodoSnapshots();
  expect(mine.map((scope) => [localStorage.getItem(scope + cache), localStorage.getItem(scope + queued)])).toEqual(mine.map(() => [null, "x"]));
  expect(localStorage.getItem(`lifeos.profile-state.joel.v1:${cache}`)).toBe("x");
});
