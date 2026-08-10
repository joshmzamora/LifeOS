"use client";

import { useEffect } from "react";

const COMPACT_ENTER_PX = 18;
const COMPACT_EXIT_PX = 8;
const KEYBOARD_ENTER_PX = 96;
const KEYBOARD_EXIT_PX = 54;

const RUNTIME_NATIVE_STYLES = `
@media (max-width: 1024px) {
  html[data-lifeos-standalone="true"] .view-header {
    cursor: default;
  }

  html[data-lifeos-standalone="true"] .workspace[data-lifeos-scrolled="true"] .view-header :where(h1, .eyebrow) {
    cursor: pointer;
  }

  html[data-lifeos-standalone="true"] .add-sheet[data-lifeos-dragging="true"] {
    contain: layout paint;
  }

  html[data-lifeos-standalone="true"] .sheet-backdrop:has(.add-sheet[data-lifeos-dragging="true"]) {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }

  html[data-lifeos-standalone="true"] .add-sheet[data-lifeos-dragging="true"] .sheet-header {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background: var(--surface);
  }

  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .sheet-backdrop {
    padding-bottom: var(--lifeos-keyboard-inset, 0px);
  }

  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .add-sheet {
    height: calc(var(--lifeos-visual-viewport-height, 100dvh) - max(env(safe-area-inset-top), 8px));
    max-height: calc(var(--lifeos-visual-viewport-height, 100dvh) - max(env(safe-area-inset-top), 8px));
    scroll-padding-bottom: 84px;
  }

  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .add-sheet .form-actions {
    padding-bottom: 12px;
  }

  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .mobile-nav-wrap,
  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .mobile-quick-add {
    transform: translate3d(0, calc(100% + 36px), 0) scale(.96);
    opacity: 0;
    pointer-events: none;
  }

  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .workspace > .change-receipt {
    transform: translate3d(0, 18px, 0) scale(.96);
    opacity: 0;
    pointer-events: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .mobile-nav-wrap,
  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .mobile-quick-add,
  html[data-lifeos-standalone="true"][data-lifeos-keyboard="true"] .workspace > .change-receipt {
    transition: none !important;
  }
}
`;

export function NativeAppChrome() {
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.lifeosStandalone !== "true") return;

    let workspace: HTMLElement | null = null;
    let observer: MutationObserver | null = null;
    let scrollFrame = 0;
    let viewportFrame = 0;
    let compact = false;
    let keyboardOpen = false;
    let lastKeyboardInset = -1;
    let lastViewportHeight = -1;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const syncScroll = () => {
      scrollFrame = 0;
      if (!workspace) return;

      const nextCompact = compact
        ? workspace.scrollTop > COMPACT_EXIT_PX
        : workspace.scrollTop >= COMPACT_ENTER_PX;

      if (nextCompact === compact && workspace.dataset.lifeosScrolled) return;
      compact = nextCompact;
      workspace.dataset.lifeosScrolled = String(compact);
    };

    const queueScrollSync = () => {
      if (scrollFrame !== 0) return;
      scrollFrame = window.requestAnimationFrame(syncScroll);
    };

    const syncViewport = () => {
      viewportFrame = 0;
      const viewport = window.visualViewport;
      const viewportHeight = Math.round(viewport?.height ?? window.innerHeight);
      const viewportTop = Math.max(0, Math.round(viewport?.offsetTop ?? 0));
      const rawInset = Math.max(0, Math.round(window.innerHeight - viewportHeight - viewportTop));
      const nextKeyboardOpen = keyboardOpen
        ? rawInset > KEYBOARD_EXIT_PX
        : rawInset >= KEYBOARD_ENTER_PX;

      if (Math.abs(viewportHeight - lastViewportHeight) >= 1) {
        lastViewportHeight = viewportHeight;
        root.style.setProperty("--lifeos-visual-viewport-height", `${viewportHeight}px`);
      }
      if (Math.abs(rawInset - lastKeyboardInset) >= 1) {
        lastKeyboardInset = rawInset;
        root.style.setProperty("--lifeos-keyboard-inset", `${rawInset}px`);
      }
      if (nextKeyboardOpen !== keyboardOpen || !root.dataset.lifeosKeyboard) {
        keyboardOpen = nextKeyboardOpen;
        root.dataset.lifeosKeyboard = String(keyboardOpen);
      }
    };

    const queueViewportSync = () => {
      if (viewportFrame !== 0) return;
      viewportFrame = window.requestAnimationFrame(syncViewport);
    };

    const bindWorkspace = () => {
      const nextWorkspace = document.querySelector<HTMLElement>(".workspace");
      if (!nextWorkspace || nextWorkspace === workspace) return Boolean(nextWorkspace);

      workspace?.removeEventListener("scroll", queueScrollSync);
      workspace = nextWorkspace;
      compact = workspace.scrollTop >= COMPACT_ENTER_PX;
      workspace.dataset.lifeosScrolled = String(compact);
      workspace.addEventListener("scroll", queueScrollSync, { passive: true });
      return true;
    };

    if (!bindWorkspace()) {
      observer = new MutationObserver(() => {
        if (!bindWorkspace()) return;
        observer?.disconnect();
        observer = null;
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    const handlePageShow = () => {
      if (!workspace || !document.contains(workspace)) bindWorkspace();
      queueScrollSync();
      queueViewportSync();
    };

    const handleHeaderTap = (event: MouseEvent) => {
      if (!workspace || workspace.scrollTop <= COMPACT_EXIT_PX) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest(".view-header")) return;
      if (target.closest("button, a, input, select, textarea, [role='button'], [contenteditable='true']")) return;
      workspace.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, textarea, select, [contenteditable='true']")) return;

      window.setTimeout(() => {
        if (document.activeElement !== target || root.dataset.lifeosKeyboard !== "true") return;
        target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
      }, 120);
    };

    window.addEventListener("pageshow", handlePageShow, { passive: true });
    window.addEventListener("resize", queueViewportSync, { passive: true });
    window.addEventListener("orientationchange", queueViewportSync, { passive: true });
    window.visualViewport?.addEventListener("resize", queueViewportSync, { passive: true });
    window.visualViewport?.addEventListener("scroll", queueViewportSync, { passive: true });
    document.addEventListener("click", handleHeaderTap);
    document.addEventListener("focusin", handleFocusIn);

    syncViewport();

    return () => {
      if (scrollFrame !== 0) window.cancelAnimationFrame(scrollFrame);
      if (viewportFrame !== 0) window.cancelAnimationFrame(viewportFrame);
      observer?.disconnect();
      workspace?.removeEventListener("scroll", queueScrollSync);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("resize", queueViewportSync);
      window.removeEventListener("orientationchange", queueViewportSync);
      window.visualViewport?.removeEventListener("resize", queueViewportSync);
      window.visualViewport?.removeEventListener("scroll", queueViewportSync);
      document.removeEventListener("click", handleHeaderTap);
      document.removeEventListener("focusin", handleFocusIn);
      root.style.removeProperty("--lifeos-visual-viewport-height");
      root.style.removeProperty("--lifeos-keyboard-inset");
      delete root.dataset.lifeosKeyboard;
    };
  }, []);

  return <style data-lifeos-native-runtime>{RUNTIME_NATIVE_STYLES}</style>;
}
