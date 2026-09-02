"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LIFEOS_CORE_VIEW_CHANGED_EVENT } from "@/components/navigation";
import { SimpleTodoView } from "@/components/simple-todo-view";

function activeCoreView(): string | undefined {
  return document.documentElement.dataset.lifeosActiveView;
}

export function TodoSurface() {
  const [workspace, setWorkspace] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(false);
  const wasActive = useRef(false);

  useEffect(() => {
    let frame = 0;
    const root = document.documentElement;
    const sync = () => {
      frame = 0;
      const nextWorkspace = document.querySelector<HTMLElement>(".workspace");
      setWorkspace((current) => current === nextWorkspace ? current : nextWorkspace);
      const nextActive = activeCoreView() === "todo";
      setActive(nextActive);
      if (nextActive) root.dataset.lifeosTodoView = "true";
      else delete root.dataset.lifeosTodoView;
      wasActive.current = nextActive;
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(sync);
    };

    const workspaceObserver = new MutationObserver(schedule);
    workspaceObserver.observe(document.body, { childList: true, subtree: true });
    window.addEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, schedule);
    schedule();
    return () => {
      workspaceObserver.disconnect();
      window.removeEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, schedule);
      if (frame) window.cancelAnimationFrame(frame);
      delete root.dataset.lifeosTodoView;
    };
  }, []);

  if (!workspace || !active) return null;
  return createPortal(<SimpleTodoView />, workspace);
}
