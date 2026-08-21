"use client";

import { useEffect } from "react";

/**
 * The To Do surface has its own add button, while the shared add-flow enhancer
 * owns the Event / Task / Shopping item picker. Route only real user taps on
 * the To Do add button through that shared picker. Programmatic clicks from
 * the picker are intentionally ignored so choosing Task or Shopping item can
 * continue into the task editor without looping back into the picker.
 */
export function TodoAddKindPickerBridge() {
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (!event.isTrusted) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest("[data-todo-add='true']")) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      // Use a short-lived shared-add trigger so AddFlowEnhancer can open the
      // same first-step picker on desktop and mobile without duplicating UI.
      const relay = document.createElement("button");
      relay.type = "button";
      relay.className = "mobile-quick-add";
      relay.setAttribute("aria-hidden", "true");
      relay.tabIndex = -1;
      relay.style.position = "fixed";
      relay.style.width = "1px";
      relay.style.height = "1px";
      relay.style.opacity = "0";
      relay.style.pointerEvents = "none";
      document.body.appendChild(relay);
      relay.click();
      relay.remove();
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, []);

  return null;
}
