/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ModalSheet } from "./modal-sheet";

let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
let now = 0;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
  onClose.mockReset();
  now = 5_000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<ModalSheet label="Event" onClose={onClose}><p>Description</p></ModalSheet>));
  vi.spyOn(host.querySelector("dialog")!, "getBoundingClientRect").mockReturnValue({ left: 100, right: 500, top: 100, bottom: 500 } as DOMRect);
  now += 1_000;
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const fire = (target: Element, type: string, clientX: number) =>
  act(async () => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY: 200 })); });

it("closes when the backdrop is tapped", async () => {
  const dialog = host.querySelector("dialog")!;
  await fire(dialog, "pointerdown", 20);
  await fire(dialog, "click", 20);
  expect(onClose).toHaveBeenCalledOnce();
});

it("stays open when the second tap of a double tap lands beside it", async () => {
  now -= 750;
  const dialog = host.querySelector("dialog")!;
  await fire(dialog, "pointerdown", 20);
  await fire(dialog, "click", 20);
  expect(onClose).not.toHaveBeenCalled();
});

it("stays open when its own margin is tapped, or a press there ends outside", async () => {
  // The dialog is the target in its margin too.
  const dialog = host.querySelector("dialog")!;
  await fire(dialog, "pointerdown", 108);
  await fire(dialog, "click", 108);
  await fire(dialog, "pointerdown", 108);
  await fire(dialog, "click", 20);
  expect(onClose).not.toHaveBeenCalled();
});

it("stays open when a text selection ends outside the sheet", async () => {
  // Browsers send that click to the closest shared ancestor, which is the dialog.
  await fire(host.querySelector("p")!, "pointerdown", 300);
  await fire(host.querySelector("dialog")!, "click", 20);
  expect(onClose).not.toHaveBeenCalled();
});

it("accepts a quick result tap after typing while still guarding the backdrop", async () => {
  const choose = vi.fn();
  await act(async () => root.render(<ModalSheet label="Event" onClose={onClose}>
    <input /><button onClick={choose}>Result</button>
  </ModalSheet>));
  now -= 900;
  const tap = () => act(async () => {
    host.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  });
  await tap();
  expect(choose).not.toHaveBeenCalled();
  await act(async () => { host.querySelector("input")!.dispatchEvent(new Event("input", { bubbles: true })); });
  await tap();
  expect(choose).toHaveBeenCalledOnce();
  const dialog = host.querySelector("dialog")!;
  await fire(dialog, "pointerdown", 20);
  await fire(dialog, "click", 20);
  expect(onClose).not.toHaveBeenCalled();
});
