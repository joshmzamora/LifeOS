// @vitest-environment jsdom
import { readSource } from "@/test/read-source";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmActionSheet } from "./confirm-action-sheet";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("confirmation dialog keyboard isolation", () => {
  it("closes the confirmation without forwarding Escape to an underlying editor", async () => {
    const onCancel = vi.fn();
    const underlyingEscape = vi.fn();
    window.addEventListener("keydown", underlyingEscape);
    try {
      await act(async () => root.render(createElement(ConfirmActionSheet, {
        open: true,
        title: "Delete event?",
        message: "This cannot be undone.",
        onConfirm: vi.fn(),
        onCancel,
      })));
      const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]');
      expect(dialog).not.toBeNull();

      const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      await act(async () => dialog!.dispatchEvent(escape));

      expect(onCancel).toHaveBeenCalledOnce();
      expect(escape.defaultPrevented).toBe(true);
      expect(underlyingEscape).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", underlyingEscape);
    }
  });

  it("keeps a pending confirmation open and prevents Escape from reaching the page", async () => {
    const onCancel = vi.fn();
    const underlyingEscape = vi.fn();
    window.addEventListener("keydown", underlyingEscape);
    try {
      await act(async () => root.render(createElement(ConfirmActionSheet, {
        open: true,
        pending: true,
        title: "Deleting event",
        message: "Please wait.",
        onConfirm: vi.fn(),
        onCancel,
      })));
      const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]');
      expect(dialog).not.toBeNull();

      const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      await act(async () => dialog!.dispatchEvent(escape));

      expect(onCancel).not.toHaveBeenCalled();
      expect(escape.defaultPrevented).toBe(true);
      expect(underlyingEscape).not.toHaveBeenCalled();
      expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    } finally {
      window.removeEventListener("keydown", underlyingEscape);
    }
  });

  it("preserves page scroll when opening and closing a confirmation", async () => {
    vi.useFakeTimers();
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const restoreFocus = vi.spyOn(opener, "focus");
    const props = {
      open: true,
      title: "Delete event?",
      message: "This cannot be undone.",
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
    };

    try {
      await act(async () => root.render(createElement(ConfirmActionSheet, props)));
      const cancel = document.querySelector<HTMLButtonElement>('[role="alertdialog"] button');
      expect(cancel).not.toBeNull();
      const focusCancel = vi.spyOn(cancel!, "focus");
      await act(async () => {
        vi.runOnlyPendingTimers();
      });
      expect(focusCancel).toHaveBeenCalledWith({ preventScroll: true });

      await act(async () => root.render(createElement(ConfirmActionSheet, { ...props, open: false })));
      expect(restoreFocus).toHaveBeenCalledWith({ preventScroll: true });
    } finally {
      vi.useRealTimers();
      opener.remove();
    }
  });

  it("focuses the dialog instead of disabled actions when opened pending", async () => {
    vi.useFakeTimers();
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const props = {
      open: true,
      pending: true,
      title: "Deleting event",
      message: "Please wait.",
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
    };
    try {
      await act(async () => root.render(createElement(ConfirmActionSheet, props)));
      const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
      const cancel = dialog.querySelector<HTMLButtonElement>("button")!;
      const cancelFocus = vi.spyOn(cancel, "focus");
      await act(async () => {
        vi.runOnlyPendingTimers();
      });

      expect(cancel.disabled).toBe(true);
      expect(document.activeElement).toBe(dialog);
      expect(cancelFocus).not.toHaveBeenCalled();

      const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
      await act(async () => dialog.dispatchEvent(tab));
      expect(tab.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(dialog);

      await act(async () => root.render(createElement(ConfirmActionSheet, { ...props, open: false })));
      expect(document.activeElement).toBe(opener);
    } finally {
      vi.useRealTimers();
      opener.remove();
    }
  });

  it("keeps focus inside the dialog during pending transitions and restores Cancel", async () => {
    vi.useFakeTimers();
    const props = {
      open: true,
      pending: false,
      title: "Delete event?",
      message: "This cannot be undone.",
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
    };
    try {
      await act(async () => root.render(createElement(ConfirmActionSheet, props)));
      await act(async () => {
        vi.runOnlyPendingTimers();
      });
      const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
      const cancel = dialog.querySelector<HTMLButtonElement>("button")!;
      expect(document.activeElement).toBe(cancel);

      await act(async () => root.render(createElement(ConfirmActionSheet, { ...props, pending: true })));
      expect(cancel.disabled).toBe(true);
      expect(document.activeElement).toBe(dialog);

      await act(async () => root.render(createElement(ConfirmActionSheet, props)));
      expect(cancel.disabled).toBe(false);
      expect(document.activeElement).toBe(cancel);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps standalone mobile confirmation actions in keyboard order and respects reduced motion", async () => {
    await act(async () => root.render(createElement(ConfirmActionSheet, {
      open: true,
      title: "Delete event?",
      message: "This cannot be undone.",
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
    })));
    const actions = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button'));
    expect(actions.map((button) => button.textContent)).toEqual(["Cancel", "Confirm"]);

    const css = readSource(import.meta.url, "../app/styles/components.css");
    const first = css.match(/html\[data-lifeos-standalone="true"\] \.confirm-action-sheet_actions button:first-child \{([^}]*)\}/)?.[1];
    const last = css.match(/html\[data-lifeos-standalone="true"\] \.confirm-action-sheet_actions button:last-child \{([^}]*)\}/)?.[1];
    expect(first).toBeDefined();
    expect(last).toBeDefined();
    expect(first).not.toMatch(/\border\s*:/);
    expect(last).not.toMatch(/\border\s*:/);

    const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{\s*\.confirm-action-sheet_backdrop,[\s\S]*?\n\}/)?.[0];
    expect(reduced).toMatch(/\.confirm-action-sheet_actions button:active \{\s*transform: none !important;/);
  });


});
