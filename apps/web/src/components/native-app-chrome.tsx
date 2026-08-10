"use client";

import { useEffect } from "react";

const COMPACT_ENTER_PX = 18;
const COMPACT_EXIT_PX = 8;

export function NativeAppChrome() {
  useEffect(() => {
    if (document.documentElement.dataset.lifeosStandalone !== "true") return;

    let workspace: HTMLElement | null = null;
    let observer: MutationObserver | null = null;
    let frame = 0;
    let compact = false;

    const sync = () => {
      frame = 0;
      if (!workspace) return;

      const nextCompact = compact
        ? workspace.scrollTop > COMPACT_EXIT_PX
        : workspace.scrollTop >= COMPACT_ENTER_PX;

      if (nextCompact === compact && workspace.dataset.lifeosScrolled) return;
      compact = nextCompact;
      workspace.dataset.lifeosScrolled = String(compact);
    };

    const queueSync = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(sync);
    };

    const bindWorkspace = () => {
      const nextWorkspace = document.querySelector<HTMLElement>(".workspace");
      if (!nextWorkspace || nextWorkspace === workspace) return Boolean(nextWorkspace);

      workspace?.removeEventListener("scroll", queueSync);
      workspace = nextWorkspace;
      compact = workspace.scrollTop >= COMPACT_ENTER_PX;
      workspace.dataset.lifeosScrolled = String(compact);
      workspace.addEventListener("scroll", queueSync, { passive: true });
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
      queueSync();
    };

    window.addEventListener("pageshow", handlePageShow, { passive: true });
    window.addEventListener("resize", queueSync, { passive: true });

    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      workspace?.removeEventListener("scroll", queueSync);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("resize", queueSync);
    };
  }, []);

  return null;
}
