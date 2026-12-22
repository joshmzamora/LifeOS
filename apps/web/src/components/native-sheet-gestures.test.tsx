/** @vitest-environment jsdom */
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NativeSheetGestures } from "./native-sheet-gestures";
import { sheetSaved } from "@/lib/pwa/sheet-motion";
import { useManagedModalKeyboard } from "./use-managed-modal-keyboard";

let host: HTMLDivElement;
let root: Root;
const media = { reduced: false, desktop: false };
const close = vi.fn();
let show: (stage: string | null) => void;
/** Mimics a form that stays open while it is saving. */
let refuses = false;

function Editor({ stage }: { stage: string }) {
  useManagedModalKeyboard({ open: true, selector: ".add-sheet", stage, onEscape: () => { close(); if (!refuses) show(null); } });
  return <div className="sheet-backdrop"><section className="add-sheet" key={stage}>
    <header className="sheet-header">{stage}</header><div className="list"><button type="button">Row</button><input /></div>
  </section></div>;
}
function App() {
  const [stage, setStage] = useState<string | null>("details");
  useEffect(() => { show = setStage; }, []);
  return <><NativeSheetGestures />{stage && <Editor key={stage} stage={stage} />}</>;
}

const sheet = () => host.querySelector<HTMLElement>(".add-sheet")!;
const exit = () => document.querySelector<HTMLElement>(".sheet-exit");
let clock = 0;
function pointer(target: Element, type: string, y = 0, { id = 1, x = 10, kind = "touch", wait = 100 } = {}) {
  clock += wait;
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, Object.fromEntries(Object.entries({ pointerId: id, pointerType: kind, clientX: x, clientY: y, timeStamp: clock })
    .map(([key, value]) => [key, { value }])));
  act(() => { target.dispatchEvent(event); });
}
/** A slow pull to `y`, still touching. The first 10px only decide that this is a pull. */
function pull(y: number, target: Element = sheet().querySelector(".sheet-header")!) {
  pointer(target, "pointerdown");
  pointer(target, "pointermove", 10);
  pointer(target, "pointermove", 10 + y);
}
const settled = () => act(async () => { await vi.advanceTimersByTimeAsync(600); });

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.assign(media, { reduced: false, desktop: false });
  refuses = false;
  close.mockReset();
  vi.stubGlobal("matchMedia", (query: string) => ({ get matches() { return query.includes("motion") ? media.reduced : media.desktop; } }));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 0, height: 600 } as DOMRect);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(<App />); });
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  exit()?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("follows the finger exactly, and lightens the page behind it", () => {
  pull(150);
  expect(sheet().style.transform).toBe("translate3d(0, 150px, 0)");
  expect(sheet().parentElement!.style.getPropertyValue("--sheet-drag")).toBe("25%");
});

it("closes after a long pull, sliding on from where the finger let go", async () => {
  pull(260);
  const element = sheet();
  pointer(element, "pointerup", 270);
  await act(async () => { await Promise.resolve(); });
  expect(close).toHaveBeenCalledOnce();
  expect(sheet()).toBeNull();
  expect(exit()!.contains(element)).toBe(true);
  expect(element.style.transform).toBe("translate3d(0, 260px, 0)");
  expect(exit()!.inert).toBe(true);
  await settled();
  expect(exit()).toBeNull();
});

it("closes on a quick flick, faster than after a slow pull", async () => {
  const header = sheet().querySelector(".sheet-header")!;
  pointer(header, "pointerdown");
  pointer(header, "pointermove", 10, { wait: 10 });
  pointer(header, "pointermove", 70, { wait: 16 });
  pointer(header, "pointermove", 130, { wait: 16 });
  pointer(header, "pointerup", 130, { wait: 4 });
  await act(async () => { await Promise.resolve(); });
  expect(close).toHaveBeenCalledOnce();
  expect(parseInt(exit()!.style.getPropertyValue("--sheet-out"))).toBeLessThan(380);
});

it("springs back after a short pull or an interrupted one", async () => {
  pull(60);
  pointer(sheet(), "pointerup", 70);
  expect(sheet().style.transform).toBe("translate3d(0, 0, 0)");
  await settled();
  expect(sheet().getAttribute("style")).toBeFalsy();
  pull(300);
  pointer(sheet(), "pointercancel", 310);
  await settled();
  expect(sheet().style.transform).toBe("");
  expect(close).not.toHaveBeenCalled();
});

it("resists, and never closes, a form with typed text", async () => {
  const input = sheet().querySelector("input")!;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  pull(200);
  expect(sheet().style.transform).toBe("translate3d(0, 40px, 0)");
  pull(400);
  pointer(sheet(), "pointerup", 410);
  await settled();
  expect(close).not.toHaveBeenCalled();
});

it("still closes after a search, which holds nothing to lose", async () => {
  const input = sheet().querySelector("input")!;
  input.type = "search";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  pull(300);
  pointer(sheet(), "pointerup", 310);
  await act(async () => { await Promise.resolve(); });
  expect(close).toHaveBeenCalledOnce();
});

const type = (field = sheet().querySelector("input")!) => field.dispatchEvent(new Event("input", { bubbles: true }));
async function longPullCloses() {
  pull(400);
  pointer(sheet(), "pointerup", 410);
  await settled();
  return close.mock.calls.length > 0;
}

it("keeps typed text through the review step and back", async () => {
  type();
  await act(async () => { show("review"); });
  expect(await longPullCloses()).toBe(false);
  await act(async () => { show("details"); });
  expect(await longPullCloses()).toBe(false);
});

it("keeps a draft restored into the form", async () => {
  sheet().dataset.sheetEdited = "";
  expect(await longPullCloses()).toBe(false);
});

it("closes again once the text is saved, or its field is gone", async () => {
  type();
  sheetSaved(sheet());
  expect(await longPullCloses()).toBe(true);
  close.mockReset();
  await act(async () => { show("rename"); });
  const field = sheet().querySelector(".list")!.appendChild(document.createElement("input"));
  type(field);
  field.remove();
  expect(await longPullCloses()).toBe(true);
});

it("leaves a tap that drifts to the browser, and claims the touch once it is a pull", () => {
  const header = sheet().querySelector(".sheet-header")!;
  const touch = (y: number) => {
    const event = new Event("touchmove", { bubbles: true, cancelable: true });
    Object.assign(event, { touches: [{ clientX: 10, clientY: y }] });
    header.dispatchEvent(event);
    return event.defaultPrevented;
  };
  pointer(header, "pointerdown");
  expect(touch(2)).toBe(false);
  expect(touch(5)).toBe(false);
  expect(touch(6)).toBe(true);
});

it("no longer counts as covering the page while it leaves", async () => {
  sheet().setAttribute("aria-modal", "true");
  await act(async () => { show(null); });
  expect(exit()!.querySelector("[aria-modal]")).toBeNull();
});

it("springs back when the sheet declines to close, such as while saving", async () => {
  refuses = true;
  pull(300);
  pointer(sheet(), "pointerup", 310);
  await settled();
  expect(close).toHaveBeenCalledOnce();
  expect(sheet().style.transform).toBe("");
  expect(exit()).toBeNull();
});

it("scrolls, instead of moving, a list that isn't at its top", () => {
  const list = sheet().querySelector<HTMLElement>(".list")!;
  list.scrollTop = 40;
  pull(150, list.querySelector("button")!);
  expect(sheet().style.transform).toBe("");
  list.scrollTop = 0;
  pointer(list, "pointerup");
  pull(150, list.querySelector("button")!);
  expect(sheet().style.transform).toBe("translate3d(0, 150px, 0)");
});

it("doesn't press the button a pull started on, and leaves the next tap alone", async () => {
  const pressed = vi.fn();
  const button = sheet().querySelector("button")!;
  button.addEventListener("click", pressed);
  pull(60, button);
  pointer(button, "pointerup", 70);
  button.click();
  expect(pressed).not.toHaveBeenCalled();
  await settled();
  button.click();
  expect(pressed).toHaveBeenCalledOnce();
});

it("ignores sideways and upward moves, text fields, the mouse, a second finger and computers", () => {
  const header = sheet().querySelector(".sheet-header")!;
  const still = () => { expect(sheet().style.transform).toBe(""); pointer(header, "pointerup"); };
  pointer(header, "pointerdown"); pointer(header, "pointermove", 5, { x: 60 }); pointer(header, "pointermove", 200, { x: 60 }); still();
  pointer(header, "pointerdown"); pointer(header, "pointermove", -20); pointer(header, "pointermove", 200); still();
  pull(150, sheet().querySelector("input")!); still();
  pointer(header, "pointerdown", 0, { kind: "mouse" }); pointer(header, "pointermove", 200, { kind: "mouse" }); still();
  pointer(header, "pointerdown"); pointer(header, "pointermove", 200, { id: 2 }); still();
  media.desktop = true; pull(150); still();
});

it("slides away however it was closed, and swaps the steps of a flow in place", async () => {
  await act(async () => { show("review"); });
  expect(exit()).toBeNull();
  expect(sheet().dataset.sheetSwap).toBe("");
  await act(async () => { show(null); });
  expect(exit()!.textContent).toContain("review");
});

it("keeps the scroll position of a sheet while it leaves", async () => {
  const element = sheet();
  element.scrollTop = 120;
  element.dispatchEvent(new Event("scroll"));
  element.scrollTop = 0; // What browsers do to an element taken out of the page.
  await act(async () => { show(null); });
  expect(element.scrollTop).toBe(120);
});

it("closes at once with reduced motion", async () => {
  media.reduced = true;
  await act(async () => { show(null); });
  expect(exit()).toBeNull();
});
