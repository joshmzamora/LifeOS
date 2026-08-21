"use client";

import { useEffect } from "react";

export function ShoppingKindSwitchBridge() {
  useEffect(() => {
    let shoppingActive = false;
    let internalTaskClick = false;
    let frame = 0;

    const style = document.createElement("style");
    style.textContent = `
.kind-switch.lifeos-three-kind-switch { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; }
.kind-switch.lifeos-three-kind-switch > button { min-width: 0; min-height: 48px; }
.kind-switch .lifeos-shopping-kind svg { width: 17px; height: 17px; flex: 0 0 auto; }
@media (max-width: 430px) {
  .kind-switch.lifeos-three-kind-switch { gap: 4px !important; }
  .kind-switch.lifeos-three-kind-switch > button { padding-inline: 8px !important; font-size: 12px !important; }
}`;
    document.head.appendChild(style);

    const textOf = (element: Element | null) => (element?.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    const latestSheet = () => {
      const sheets = [...document.querySelectorAll<HTMLElement>(".add-sheet")];
      return sheets[sheets.length - 1] ?? null;
    };

    const applyShoppingCopy = (sheet: HTMLElement, form: HTMLFormElement) => {
      const heading = sheet.querySelector<HTMLElement>(".sheet-header h2");
      if (heading) heading.textContent = "New shopping item";
      const titleInput = form.querySelector<HTMLInputElement>("input[name='title']");
      if (titleInput) titleInput.placeholder = "What do you need to buy?";
      const titleLabel = titleInput?.closest("label")?.querySelector<HTMLElement>(":scope > span");
      if (titleLabel) titleLabel.textContent = "Item";
      const planNow = form.querySelector<HTMLInputElement>("input[name='planNow']");
      if (planNow?.checked) {
        planNow.checked = false;
        planNow.dispatchEvent(new Event("input", { bubbles: true }));
        planNow.dispatchEvent(new Event("change", { bubbles: true }));
      }
      const optional = form.querySelector<HTMLInputElement>("input[name='schedulingType'][value='optional']");
      if (optional && !optional.checked) {
        optional.checked = true;
        optional.dispatchEvent(new Event("input", { bubbles: true }));
        optional.dispatchEvent(new Event("change", { bubbles: true }));
      }
    };

    const enhance = () => {
      frame = 0;
      const sheet = latestSheet();
      if (!sheet) {
        shoppingActive = false;
        return;
      }

      const form = sheet.querySelector<HTMLFormElement>("form.item-form");
      const kindSwitch = sheet.querySelector<HTMLElement>(".kind-switch");
      const heading = sheet.querySelector<HTMLElement>("h2");

      if (!form || !kindSwitch) {
        if (shoppingActive && heading && textOf(heading).includes("add task")) {
          heading.textContent = "Add shopping item";
          const previewLabel = [...sheet.querySelectorAll<HTMLElement>("small")].find((item) => item.textContent?.trim() === "New task");
          if (previewLabel) previewLabel.textContent = "Shopping item";
          const primary = [...sheet.querySelectorAll<HTMLButtonElement>("button")].find((button) => textOf(button).includes("create task"));
          if (primary) primary.textContent = "Add item";
        }
        return;
      }

      const buttons = [...kindSwitch.querySelectorAll<HTMLButtonElement>("button")];
      const eventButton = buttons.find((button) => textOf(button) === "event") ?? null;
      const taskButton = buttons.find((button) => textOf(button) === "task") ?? null;
      if (!taskButton) return;

      if (sheet.dataset.lifeosTaskPreset === "shopping" || textOf(heading).includes("shopping")) shoppingActive = true;

      kindSwitch.classList.add("lifeos-three-kind-switch");
      let shoppingButton = kindSwitch.querySelector<HTMLButtonElement>(".lifeos-shopping-kind");
      if (!shoppingButton) {
        shoppingButton = document.createElement("button");
        shoppingButton.type = "button";
        shoppingButton.className = "lifeos-shopping-kind";
        shoppingButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg><span>Shopping</span>';
        shoppingButton.setAttribute("aria-label", "Shopping item");
        shoppingButton.addEventListener("click", () => {
          shoppingActive = true;
          internalTaskClick = true;
          taskButton.click();
          internalTaskClick = false;
          window.requestAnimationFrame(schedule);
        });
        kindSwitch.appendChild(shoppingButton);
      }

      if (shoppingActive) {
        eventButton?.setAttribute("data-active", "false");
        taskButton.setAttribute("data-active", "false");
        shoppingButton.setAttribute("data-active", "true");
        shoppingButton.setAttribute("aria-pressed", "true");
        applyShoppingCopy(sheet, form);
      } else {
        shoppingButton.setAttribute("data-active", "false");
        shoppingButton.setAttribute("aria-pressed", "false");
      }
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(enhance);
    };

    const handleClick = (event: MouseEvent) => {
      if (internalTaskClick || !(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>(".kind-switch button");
      if (!button || button.classList.contains("lifeos-shopping-kind")) return;
      const label = textOf(button);
      if (label === "event" || label === "task") {
        shoppingActive = false;
        schedule();
      }
    };

    document.addEventListener("click", handleClick, true);
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-lifeos-task-preset"],
    });
    schedule();

    return () => {
      document.removeEventListener("click", handleClick, true);
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      style.remove();
    };
  }, []);

  return null;
}
