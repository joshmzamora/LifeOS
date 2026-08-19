"use client";

import { useEffect } from "react";
import { isNativeTabletViewport, resolveNativeTabletShortcut } from "@/lib/pwa/native-tablet-shortcuts";

const EDITABLE = "input, textarea, select, [contenteditable='true']";

export function NativeTabletChrome() {
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.lifeosStandalone !== "true") return;

    let observer: MutationObserver | null = null;

    const syncTabletState = () => {
      const width = Math.round(window.visualViewport?.width ?? window.innerWidth);
      const tablet = isNativeTabletViewport(width, navigator.maxTouchPoints);
      root.dataset.lifeosTablet = String(tablet);
      if (!tablet) {
        delete root.dataset.lifeosTabletSize;
        return;
      }
      root.dataset.lifeosTabletSize = width <= 1024 ? "compact" : "wide";
    };

    const annotateShortcuts = () => {
      const navButtons = document.querySelectorAll<HTMLElement>(".primary-nav button[data-index]");
      if (navButtons.length === 0) return false;

      document.querySelectorAll<HTMLElement>('.primary-nav button[data-index="0"]').forEach((button) => button.setAttribute("aria-keyshortcuts", "Meta+1"));
      document.querySelectorAll<HTMLElement>('.primary-nav button[data-index="1"]').forEach((button) => button.setAttribute("aria-keyshortcuts", "Meta+2"));
      document.querySelectorAll<HTMLElement>('.primary-nav button[data-index="2"]').forEach((button) => button.setAttribute("aria-keyshortcuts", "Meta+3"));
      document.querySelectorAll<HTMLElement>('.primary-nav button[data-index="3"]').forEach((button) => button.setAttribute("aria-keyshortcuts", "Meta+4"));
      document.querySelectorAll<HTMLElement>('.primary-nav button[data-index="4"]').forEach((button) => button.setAttribute("aria-keyshortcuts", "Meta+5"));
      document.querySelector<HTMLElement>(".sidebar-add")?.setAttribute("aria-keyshortcuts", "Meta+N");
      document.querySelector<HTMLElement>(".mobile-quick-add")?.setAttribute("aria-keyshortcuts", "Meta+N");
      document.querySelector<HTMLElement>("[data-todo-add='true']")?.setAttribute("aria-keyshortcuts", "Meta+N");
      return true;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (root.dataset.lifeosTablet !== "true") return;
      const target = event.target;
      const editable = target instanceof Element && Boolean(target.closest(EDITABLE));
      const shortcut = resolveNativeTabletShortcut({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        editable,
      });
      if (!shortcut) return;

      event.preventDefault();
      if (shortcut.kind === "new") {
        if (root.dataset.lifeosTodoView === "true") {
          document.querySelector<HTMLButtonElement>("[data-todo-add='true']")?.click();
        } else {
          document.querySelector<HTMLButtonElement>(".sidebar-add")?.click();
        }
        return;
      }

      document.querySelector<HTMLButtonElement>(`.primary-nav button[data-index="${shortcut.index}"]`)?.click();
    };

    syncTabletState();
    if (!annotateShortcuts()) {
      observer = new MutationObserver(() => {
        if (!annotateShortcuts()) return;
        observer?.disconnect();
        observer = null;
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    window.addEventListener("resize", syncTabletState, { passive: true });
    window.visualViewport?.addEventListener("resize", syncTabletState, { passive: true });
    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", syncTabletState);
      window.visualViewport?.removeEventListener("resize", syncTabletState);
      document.removeEventListener("keydown", handleKeyDown, true);
      delete root.dataset.lifeosTablet;
      delete root.dataset.lifeosTabletSize;
    };
  }, []);

  return null;
}
