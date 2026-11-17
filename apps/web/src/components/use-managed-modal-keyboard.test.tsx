// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useManagedModalKeyboard } from "./use-managed-modal-keyboard";

let host: HTMLDivElement;
let root: Root;

function Fixture() {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState("details");
  useManagedModalKeyboard({
    open,
    selector: "#test-editor",
    stage,
    initialSelector: stage === "details" ? "#title" : undefined,
    onEscape: () => setOpen(false),
  });
  return createElement("div", null,
    createElement("button", { id: "launcher", onClick: () => setOpen(true) }, "Open"),
    open && createElement("section", { id: "test-editor", role: "dialog", tabIndex: -1 },
      stage === "details"
        ? createElement("input", { id: "title", "aria-label": "Title" })
        : createElement("button", { id: "review-first" }, "Review"),
      createElement("button", { id: "change", onClick: () => setStage("review") }, "Next"),
      createElement("button", { id: "last" }, "Last"),
    ),
  );
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(callback, 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{ width: 44, height: 44 }] as unknown as DOMRectList);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function key(name: string, shiftKey = false) {
  await act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: name, shiftKey, bubbles: true, cancelable: true })));
}
async function paint() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
}

describe("managed modal keyboard ownership", () => {
  it("focuses the editor, traps Tab and Shift+Tab, moves focus on stage changes and restores the opener", async () => {
    await act(async () => root.render(createElement(Fixture)));
    const launch = host.querySelector<HTMLButtonElement>("#launcher")!;
    launch.focus();
    await act(async () => launch.click());
    await paint();
    expect(document.activeElement?.id).toBe("title");

    await key("Tab", true);
    expect(document.activeElement?.id).toBe("last");
    await key("Tab");
    expect(document.activeElement?.id).toBe("title");

    await act(async () => host.querySelector<HTMLButtonElement>("#change")!.click());
    await paint();
    expect(document.activeElement?.id).toBe("test-editor");
    await key("Escape");
    expect(host.querySelector("#test-editor")).toBeNull();
    expect(document.activeElement).toBe(launch);
  });
});
