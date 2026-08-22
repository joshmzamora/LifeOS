"use client";

import { useEffect } from "react";

function textOf(element: Element | null): string {
  return (element?.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function sharedAddButton(): HTMLButtonElement | null {
  const candidates = Array.from(document.querySelectorAll<HTMLButtonElement>(
    ".mobile-quick-add, .sidebar-add, .desktop-web-tool-primary",
  ));
  return candidates.find((button) => button.isConnected && !button.disabled) ?? null;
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

      const sharedAdd = sharedAddButton();
      if (!sharedAdd) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      // Relay through a real LifeOS Add control. AddFlowEnhancer stores that
      // control as the picker source, so choosing Event can replay its actual
      // click handler instead of a synthetic button with no behavior attached.
      sharedAdd.click();
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, []);

  return null;
}
