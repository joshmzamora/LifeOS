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

function hideEventChoice(attempt = 0): void {
  const picker = document.querySelector<HTMLElement>(".lifeos-add-kind-picker");
  if (!picker) {
    if (attempt < 12) window.requestAnimationFrame(() => hideEventChoice(attempt + 1));
    return;
  }

  const eventOption = [...picker.querySelectorAll<HTMLButtonElement>(".lifeos-add-kind-option")]
    .find((button) => textOf(button).startsWith("event"));
  if (eventOption) eventOption.style.display = "none";
}

/**
 * The To Do surface has multiple add entry points, while the shared add-flow
 * enhancer owns the Event / Task / Shopping item picker. Route only real user
 * taps through that picker. Programmatic clicks from the picker are ignored so
 * choosing Task or Shopping can continue directly into the editor.
 *
 * To Do intentionally has no Event choice: calendar events belong in Calendar.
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

      // Relay through a real LifeOS Add control so the shared picker still owns
      // Task / Shopping creation, then remove Event only for this To Do launch.
      sharedAdd.click();
      window.requestAnimationFrame(() => hideEventChoice());
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, []);

  return null;
}
