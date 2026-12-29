// @vitest-environment jsdom
import { listLoaders } from "@/lib/navigation/list-preload";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TodoWorkspace } from "./todo-workspace";

vi.mock("./todo-document-editor", () => ({
  TodoDocumentEditor: ({ openTasks }: { openTasks(): void }) => createElement("button", { onClick: openTasks }, "Open task lists"),
}));
vi.mock("./tracker-dashboard-v2", () => ({ TrackerDashboardV2: () => null }));

const nothing = async () => undefined;
const handled = vi.fn();
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const entry = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add task to Personal"]')!;
const render = (trackOpenRequest = 0) => act(async () => root.render(createElement(TodoWorkspace, {
  shared: { tasks: [], status: "All changes saved", mutate: nothing, retry: nothing, flush: nothing, locked: false, lockNotice: null, lockEnded: null },
  workSessions: [], onAddDetailed: () => undefined, onOpenTask: () => undefined, trackOpenRequest, onTrackRequestHandled: handled,
})));
async function click(text: string) {
  const buttons = [...host.querySelectorAll("button")].filter(item => (item.ariaLabel ?? item.textContent) === text);
  expect(buttons).toHaveLength(1);
  await act(async () => buttons[0].click());
}

beforeEach(async () => {
  localStorage.clear();
  handled.mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await render();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(entry(), "One\nTwo");
    entry().dispatchEvent(new Event("input", { bubbles: true }));
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

for (const via of ["tasks", "document", "shortcut"] as const) {
  it(`opens Track once from ${via} and returns in one tap with the draft intact`, async () => {
    const original = entry();
    if (via === "document") {
      await click("Open document");
      expect(original.closest<HTMLElement>(".view.doc-secondary")!.style.display).toBe("none");
    }
    if (via === "shortcut") {
      await render(22);
      expect(handled).toHaveBeenCalledExactlyOnceWith(22);
    } else {
      await act(async () => { window.dispatchEvent(new Event("lifeos:open-track")); });
    }
    await click("Back to tasks");
    await render(via === "shortcut" ? 22 : 0);
    expect(host.querySelector('[aria-label="Daily tracking"]')).toBeNull();
    expect(entry()).toBe(original);
    expect(entry().closest<HTMLElement>(".view.doc-secondary")!.style.display).toBe("");
    expect(entry().value).toBe("One\nTwo");
  });
}

it("keeps an unsent task draft while the document is open", async () => {
  await click("Open document");
  await vi.waitFor(async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); }); expect(host.textContent).toContain("Open task lists"); });
  expect(entry().closest<HTMLElement>(".view.doc-secondary")!.style.display).toBe("none");
  await click("Open task lists");
  expect(entry().value).toBe("One\nTwo");
  expect(entry().closest<HTMLElement>(".view.doc-secondary")!.style.display).toBe("");
});

it("lets the user retry a missing editor without losing the draft", async () => {
  const load = vi.spyOn(listLoaders, "TodoDocumentEditor").mockRejectedValueOnce(new Error("offline"));
  await click("Open document");
  expect(host.textContent).toContain("Couldn’t open the document");
  await click("Try again");
  expect(load).toHaveBeenCalledTimes(2);
  await click("Open task lists");
  expect(entry().value).toBe("One\nTwo");
});

it("ignores a late editor download after Back to tasks", async () => {
  const editor = await listLoaders.TodoDocumentEditor();
  let finish!: (value: typeof editor) => void;
  const pending = new Promise<typeof editor>(resolve => { finish = resolve; });
  vi.spyOn(listLoaders, "TodoDocumentEditor").mockReturnValueOnce(pending);
  await click("Open document");
  await click("Back to tasks");
  await act(async () => finish(editor));
  expect(host.textContent).not.toContain("Open task lists");
  expect(entry().value).toBe("One\nTwo");
  expect(entry().closest<HTMLElement>(".view.doc-secondary")!.style.display).toBe("");
});
