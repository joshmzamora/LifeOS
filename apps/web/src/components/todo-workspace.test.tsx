// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { TodoWorkspace } from "./todo-workspace";

vi.mock("./todo-document-editor", () => ({
  TodoDocumentEditor: ({ openTasks }: { openTasks(): void }) => createElement("button", { onClick: openTasks }, "Open task lists"),
}));
vi.mock("./tracker-dashboard-v2", () => ({ TrackerDashboardV2: () => null }));

it("keeps an unsent task draft while the document is open", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const click = async (text: string) => act(async () => [...host.querySelectorAll("button")].find(item => (item.ariaLabel ?? item.textContent) === text)!.click());
  const entry = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')!;
  const nothing = async () => undefined;
  try {
    await act(async () => root.render(createElement(TodoWorkspace, {
      shared: { tasks: [], status: "All changes saved", mutate: nothing, retry: nothing, flush: nothing, locked: false, lockNotice: null, lockEnded: null },
      workSessions: [], onAddDetailed: () => undefined, onOpenTask: () => undefined,
    })));
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(entry(), "One\nTwo");
      entry().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Open document");
    await vi.waitFor(async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); }); expect(host.textContent).toContain("Open task lists"); });
    expect(entry().closest<HTMLElement>(".view.doc-secondary")!.style.display).toBe("none");
    await click("Open task lists");
    expect(entry().value).toBe("One\nTwo");
    expect(entry().closest<HTMLElement>(".view.doc-secondary")!.style.display).toBe("");
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
