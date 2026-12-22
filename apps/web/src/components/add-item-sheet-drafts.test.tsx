/** @vitest-environment jsdom */
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AddItemSheet } from "./add-item-sheet";

const unused = async () => { throw new Error("not submitted"); };
const props: ComponentProps<typeof AddItemSheet> = {
  open: true, initialKind: "task", onClose: () => undefined, onProposeEvent: unused, onProposeTask: unused,
  onProposeTaskUpdate: unused, onApplyProposal: unused, onProposalApplied: () => undefined,
};
const holdsText = () => document.querySelector(".add-sheet")!.hasAttribute("data-sheet-edited");
const frame = () => act(async () => { await vi.advanceTimersByTimeAsync(20); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.documentElement.dataset.lifeosStandalone = "true";
  sessionStorage.clear();
});
afterEach(() => {
  delete document.documentElement.dataset.lifeosStandalone;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("still holds text after switching from Task to Event, so a pull can't close it", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => { root.render(<AddItemSheet {...props} />); });
  await frame();
  expect(holdsText()).toBe(false);

  const title = document.querySelector<HTMLInputElement>('input[name="title"]')!;
  // Through the prototype, as typing does: React ignores a value it saw being set.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(title, "Read chapter 4");
  await act(async () => { title.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(holdsText()).toBe(true);

  const event = [...document.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Event")!;
  await act(async () => { event.click(); });
  await frame();
  expect(document.querySelector<HTMLInputElement>('input[name="title"]')!.value).toBe("");
  expect(holdsText()).toBe(true);
  await act(async () => { root.unmount(); });
  host.remove();
});
