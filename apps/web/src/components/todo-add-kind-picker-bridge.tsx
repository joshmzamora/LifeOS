"use client";

import { useEffect } from "react";

function textOf(element: Element | null): string {
  return (element?.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * The To Do surface has multiple add entry points, while the shared add-flow
 * enhancer owns the Event / Task / Shopping item picker. Route only real user
 * taps through that picker. Programmatic clicks from the picker are ignored so
 * choosing Task or Shopping can continue directly into the editor.
 */
export function TodoAddKindPickerBridge() {
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (!event.isTrusted) return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      const explicitAdd = target.closest<HTMLButtonElement>("[data-todo-add='true']");
      const todoButton = target.closest<HTMLButtonElement>("[data-todo-view='true'] button");
      const fallbackAdd = todoButton && textOf(todoButton).startsWith("add task") ? todoButton : null;
      if (!explicitAdd && !fallbackAdd) return;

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
