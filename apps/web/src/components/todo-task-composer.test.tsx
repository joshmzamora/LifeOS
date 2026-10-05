// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TodoTaskComposer } from "./todo-task-composer";

let host: HTMLDivElement;
let root: Root;
const create = vi.fn<(title: string) => Promise<void>>();

async function fill(value: string) {
  const input = host.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return input;
}

async function submit() {
  await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  create.mockReset().mockResolvedValue(undefined);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(TodoTaskComposer, { label: "Personal", create, inputRef: () => undefined, onFocus: () => undefined })); });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("task composer interactions", () => {
  it("stays present after blur and supports successive Enter submissions", async () => {
    const input = await fill("First task");
    await act(async () => { input.focus(); input.blur(); });
    expect(host.querySelector("textarea")).toBe(input);
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
    expect(input.value).toBe("");
    await fill("Second task");
    await submit();
    expect(create.mock.calls).toEqual([["First task"], ["Second task"]]);
  });

  it("adds pasted lines separately and shows the unsaved suffix after a failure", async () => {
    create.mockImplementationOnce(async () => undefined).mockImplementationOnce(async () => { throw new Error("Storage full"); });
    const input = await fill("One\nTwo\nThree");
    await submit();
    expect(input.value).toBe("Two\nThree");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Storage full");
    await submit();
    expect(input.value).toBe("");
    expect(create.mock.calls.map(call => call[0])).toEqual(["One", "Two", "Two", "Three"]);
  });

  it("prevents a double submission before React updates the disabled state", async () => {
    let resolve!: () => void;
    create.mockImplementation(() => new Promise<void>(done => { resolve = done; }));
    await fill("Only once");
    await act(async () => {
      const form = host.querySelector("form")!;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(create).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
  });

  it("allows Shift+Enter and IME confirmation without prematurely submitting", async () => {
    const input = await fill("Draft");
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
    });
    expect(create).not.toHaveBeenCalled();
    expect(input.value).toBe("Draft");
  });
});
