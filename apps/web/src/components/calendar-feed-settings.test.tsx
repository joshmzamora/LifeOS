// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("./outlook-ics-import", () => ({ OutlookIcsImport: () => null }));
vi.mock("@/lib/storage/workspace", () => ({ getWorkspaceId: () => "workspace_test", WORKSPACE_HEADER: "x-lifeos-workspace" }));
import { CalendarFeedSettings } from "./calendar-feed-settings";

let root: Root;
let host: HTMLDivElement;
const link = () => host.querySelector<HTMLInputElement>("input")?.value;
const press = async (label: string) => {
  const button = [...host.querySelectorAll("button")].find((item) => item.textContent?.includes(label))!;
  await act(async () => { button.click(); });
};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => { queueMicrotask(() => run(0)); return 1; });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("shows the current link when the reply to Regenerate is lost", async () => {
  let token = "old";
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method === "POST") {
      token = "new";
      throw new TypeError("Connection lost");
    }
    return Response.json({ enabled: true, token, profileLabel: "Josh", updatedAt: "2026-12-01T00:00:00Z" });
  }));
  await act(async () => { root.render(createElement(CalendarFeedSettings)); });
  expect(link()).toContain("/calendar/old.ics");
  await press("Regenerate link");
  expect(link()).toContain("/calendar/new.ics");
  expect(host.textContent).toContain("Connection lost");
});
