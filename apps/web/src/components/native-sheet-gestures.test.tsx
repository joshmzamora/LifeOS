/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import { NativeSheetGestures } from "./native-sheet-gestures";
import { useManagedModalKeyboard } from "./use-managed-modal-keyboard";

let host: HTMLDivElement;
let root: Root;
let sheet: HTMLElement;
let header: HTMLElement;
let backdrop: HTMLElement;
let motion: { matches: boolean };
let escape: Mock<(event: KeyboardEvent) => void>;

function pointer(target: Element, type: string, id = 1, y = 10, x = 10) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerId: id, pointerType: "touch", button: 0, clientX: x, clientY: y });
  target.dispatchEvent(event);
}

function dragTo(y: number) {
  pointer(header, "pointerdown");
  vi.advanceTimersByTime(200);
  pointer(sheet, "pointermove", 1, y);
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  motion = { matches: false };
  vi.stubGlobal("matchMedia", vi.fn(() => motion));
  document.documentElement.dataset.lifeosStandalone = "true";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<><NativeSheetGestures /><div className="sheet-backdrop"><section className="add-sheet"><header className="sheet-header">Editor</header></section></div></>);
  });
  sheet = host.querySelector(".add-sheet")!;
  header = host.querySelector(".sheet-header")!;
  backdrop = host.querySelector(".sheet-backdrop")!;
  vi.spyOn(sheet, "getBoundingClientRect").mockReturnValue({ top: 0, height: 600 } as DOMRect);
  escape = vi.fn();
  window.addEventListener("keydown", escape);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  window.removeEventListener("keydown", escape);
  delete document.documentElement.dataset.lifeosStandalone;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps the first finger in control when another finger touches the sheet", () => {
  dragTo(40);
  const transform = sheet.style.transform;
  pointer(header, "pointerdown", 2, 40);
  pointer(sheet, "pointermove", 2, 200);
  pointer(sheet, "pointerup", 2, 200);
  expect(sheet.style.transform).toBe(transform);
  pointer(sheet, "pointercancel");
  vi.runAllTimers();
  expect(sheet.style.transform).toBe("");
  expect(escape).not.toHaveBeenCalled();
});

it("cancels stale snap-back cleanup before the next drag", () => {
  dragTo(25);
  pointer(sheet, "pointerup", 1, 25);
  pointer(header, "pointerdown");
  pointer(sheet, "pointermove", 1, 50);
  const transform = sheet.style.transform;
  vi.advanceTimersByTime(500);
  expect(sheet.style.transform).toBe(transform);
  expect(sheet.dataset.lifeosDragging).toBe("true");
});

it("cancels an old dismissal when the user grabs the sheet again", () => {
  dragTo(220);
  pointer(sheet, "pointerup", 1, 220);
  pointer(header, "pointerdown");
  vi.advanceTimersByTime(500);
  expect(escape).not.toHaveBeenCalled();
  expect(sheet.dataset.lifeosDragging).toBe("true");
});

it("does not send Escape after the dismissed sheet has been removed", () => {
  dragTo(220);
  pointer(sheet, "pointerup", 1, 220);
  backdrop.remove();
  vi.runAllTimers();
  expect(escape).not.toHaveBeenCalled();
  host.append(backdrop);
});

it("still dismisses a connected sheet after a deliberate downward swipe", () => {
  dragTo(220);
  pointer(sheet, "pointerup", 1, 220);
  vi.runAllTimers();
  expect(escape).toHaveBeenCalledTimes(1);
  expect(escape.mock.calls[0][0].key).toBe("Escape");
  expect(sheet.style.transform).toBe("");
});

it("closes the event and task editor, whose keyboard handling lives on the document", async () => {
  const close = vi.fn();
  function Editor() {
    useManagedModalKeyboard({ open: true, selector: ".add-sheet", stage: "details", onEscape: close });
    return null;
  }
  await act(async () => {
    root.render(<><NativeSheetGestures /><div className="sheet-backdrop"><section className="add-sheet"><header className="sheet-header">Editor</header></section></div><Editor /></>);
  });
  dragTo(220);
  pointer(sheet, "pointerup", 1, 220);
  vi.runAllTimers();
  expect(close).toHaveBeenCalledTimes(1);
});

it("uses the current reduced-motion preference without remounting", () => {
  motion.matches = true;
  dragTo(25);
  pointer(sheet, "pointerup", 1, 25);
  expect(sheet.style.transition).toContain("0ms");
  vi.advanceTimersByTime(12);
  expect(sheet.style.transform).toBe("");
});

it("restores the sheet if pointer capture is interrupted", () => {
  dragTo(220);
  pointer(sheet, "lostpointercapture");
  vi.runAllTimers();
  expect(sheet.style.transform).toBe("");
  expect(escape).not.toHaveBeenCalled();
});

it("cleans up settling styles and callbacks when the gesture owner unmounts", async () => {
  dragTo(25);
  pointer(sheet, "pointerup", 1, 25);
  await act(async () => { root.render(null); });
  expect(sheet.style.transform).toBe("");
  expect(backdrop.style.opacity).toBe("");
  vi.runAllTimers();
  expect(escape).not.toHaveBeenCalled();
});
