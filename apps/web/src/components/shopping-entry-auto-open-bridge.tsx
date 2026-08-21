"use client";

import { useEffect } from "react";

function textOf(element: Element | null): string {
  return (element?.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function visibleButton(buttons: HTMLButtonElement[]): HTMLButtonElement | null {
  return buttons.find((button) => button.getClientRects().length > 0) ?? buttons[0] ?? null;
}

function todoNavigationButton(): HTMLButtonElement | null {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>(".primary-nav .nav-item")];
  return visibleButton(buttons.filter((button) => textOf(button) === "to do"));
}

function todoAddButton(): HTMLButtonElement | null {
  return visibleButton([...document.querySelectorAll<HTMLButtonElement>("[data-todo-add='true']")]);
}

function shoppingTitleInput(): HTMLInputElement | null {
  const sheets = [...document.querySelectorAll<HTMLElement>(".add-sheet")];
  const sheet = sheets[sheets.length - 1] ?? null;
  return sheet?.querySelector<HTMLInputElement>("form.item-form input[name='title']") ?? null;
}

export function ShoppingEntryAutoOpenBridge() {
  useEffect(() => {
    let frame = 0;
    let runId = 0;

    const finishInEditor = (input: HTMLInputElement) => {
      const sheet = input.closest<HTMLElement>(".add-sheet");
      if (sheet) sheet.dataset.lifeosTaskPreset = "shopping";
      window.requestAnimationFrame(() => {
        input.focus({ preventScroll: true });
        input.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    };

    const ensureShoppingEditor = (id: number, attempt = 0, addClicked = false) => {
      if (id !== runId) return;

      const input = shoppingTitleInput();
      if (input) {
        finishInEditor(input);
        return;
      }

      if (attempt === 0) todoNavigationButton()?.click();

      let nextAddClicked = addClicked;
      if (!nextAddClicked && attempt >= 1) {
        const add = todoAddButton();
        if (add) {
          // This programmatic click bypasses the first-step picker bridge and
          // opens the actual item editor after Shopping has been selected.
          add.click();
          nextAddClicked = true;
        }
      }

      if (attempt < 36) {
        frame = window.requestAnimationFrame(() => ensureShoppingEditor(id, attempt + 1, nextAddClicked));
      }
    };

    const handleClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const option = event.target.closest<HTMLButtonElement>(".lifeos-add-kind-option");
      if (!option || !textOf(option).startsWith("shopping item")) return;

      runId += 1;
      const id = runId;
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => ensureShoppingEditor(id));
    };

    document.addEventListener("click", handleClick, true);
    return () => {
      runId += 1;
      document.removeEventListener("click", handleClick, true);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
