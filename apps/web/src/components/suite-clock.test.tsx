// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SharedSuiteProvider } from "@/lib/hooks/use-shared-suite";
import { generateInstances } from "@/lib/suite/suite-model";
import { SuiteChoresBoard } from "./suite-chores-board";

vi.mock("@/lib/storage/shared-suite-live", () => ({ connectSharedSuite: () => () => undefined }));

let root: Root;
let host: HTMLDivElement;
async function settle(ms = 100) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame"] });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("BroadcastChannel", undefined);
  HTMLDialogElement.prototype.showModal ??= () => undefined;
  HTMLDialogElement.prototype.close ??= () => undefined;
  localStorage.clear();
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const names = (label: string) =>
  Array.from(host.querySelectorAll(`section[aria-label="${label}"] .suite-instance strong`), (item) => item.textContent);

describe("time passing with the app open", () => {
  it("shows the new week's chores when the week turns over without a connection", async () => {
    // Sunday 11:59 PM CST in Dallas rolls over to Monday 12:00 AM CST offline.
    vi.setSystemTime("2026-12-14T05:59:00Z");
    const instances = generateInstances(["2026-12-07", "2026-12-14"], ["2026-12"]);
    let online = true;
    vi.stubGlobal("fetch", vi.fn(async () => {
      if (!online) throw new TypeError("offline");
      return Response.json({ revision: 1, instances, xpEvents: [] });
    }));
    await act(async () => root.render(createElement(SharedSuiteProvider, null, createElement(SuiteChoresBoard))));
    await settle();
    const mine = (week: string) => instances.filter((item) => item.periodKey === week && item.assignee === "josh").map((item) => item.title);
    expect(names("Yours this week")).toEqual(mine("2026-12-07"));
    online = false;
    await settle(3 * 60_000);
    expect(names("Yours this week")).toEqual(mine("2026-12-14"));
  });
});
