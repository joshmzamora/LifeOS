"use client";

import { CalendarPlus, CheckSquare2, ShoppingBag, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type AddPreset = "event" | "task" | "shopping";
type TaskPreset = Exclude<AddPreset, "event">;

const STYLES = `
.lifeos-add-kind-backdrop {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: grid;
  place-items: end center;
  padding: 18px 16px max(18px, env(safe-area-inset-bottom));
  background: rgba(20, 32, 27, .24);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

.lifeos-add-kind-picker {
  width: min(100%, 560px);
  padding: 10px 16px 18px;
  border: 1px solid rgba(20, 32, 27, .09);
  border-radius: 28px;
  background: #fffef9;
  color: #14201b;
  box-shadow: 0 22px 70px rgba(20, 32, 27, .18);
  animation: lifeos-add-kind-in 160ms cubic-bezier(.22,.72,.2,1) both;
}

@keyframes lifeos-add-kind-in {
  from { opacity: .65; transform: translateY(18px) scale(.985); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.lifeos-add-kind-handle {
  width: 48px;
  height: 5px;
  margin: 2px auto 14px;
  border-radius: 999px;
  background: rgba(20, 32, 27, .16);
}

.lifeos-add-kind-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 2px 2px 16px;
}

.lifeos-add-kind-header h2 {
  margin: 0;
  font-size: 28px;
  font-weight: 760;
  line-height: 1.02;
  letter-spacing: -.045em;
}

.lifeos-add-kind-header p {
  margin: 6px 0 0;
  color: #6b746f;
  font-size: 13px;
  line-height: 1.4;
}

.lifeos-add-kind-close {
  width: 48px;
  min-width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 15px;
  background: #eeece5;
  color: #14201b;
  cursor: pointer;
}

.lifeos-add-kind-options {
  display: grid;
  gap: 10px;
}

.lifeos-add-kind-option {
  width: 100%;
  min-height: 76px;
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) auto;
  align-items: center;
  gap: 13px;
  padding: 10px 14px;
  border: 1px solid rgba(20, 32, 27, .10);
  border-radius: 18px;
  background: #fffef9;
  color: #14201b;
  cursor: pointer;
  text-align: left;
  transition: transform 90ms ease, background 120ms ease;
}

.lifeos-add-kind-option:active {
  transform: scale(.98);
  background: #f7f5ef;
}

.lifeos-add-kind-option > span:first-child {
  width: 52px;
  height: 52px;
  display: grid;
  place-items: center;
  border-radius: 16px;
  background: #e4efe9;
  color: #10513f;
}

.lifeos-add-kind-copy {
  min-width: 0;
  display: grid;
  gap: 3px;
}

.lifeos-add-kind-copy strong {
  font-size: 16px;
  font-weight: 720;
}

.lifeos-add-kind-copy small {
  color: #6b746f;
  font-size: 12px;
  line-height: 1.35;
}

.lifeos-add-kind-chevron {
  color: #8a918d;
  font-size: 22px;
  line-height: 1;
}

.item-form[data-lifeos-task-details="collapsed"] [data-lifeos-advanced-field="true"] {
  display: none !important;
}

.lifeos-task-more-options,
.lifeos-duration-toggle,
.lifeos-skip-scheduling {
  width: 100%;
  min-height: 50px;
  font: inherit;
  cursor: pointer;
}

.lifeos-task-more-options {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 16px;
  border: 1px solid rgba(20, 32, 27, .10);
  border-radius: 14px;
  background: color-mix(in srgb, var(--surface) 97%, white);
  color: var(--green);
  font-size: 13px;
  font-weight: 700;
}

.lifeos-task-more-options:active {
  transform: scale(.985);
  background: var(--paper-deep);
}

.add-sheet [data-lifeos-duration-question="true"] {
  display: none !important;
}

.add-sheet[data-lifeos-duration-expanded="true"] [data-lifeos-duration-question="true"],
.add-sheet[data-lifeos-duration-required="true"] [data-lifeos-duration-question="true"] {
  display: block !important;
}

.lifeos-duration-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 15px;
  border: 1px solid rgba(20, 32, 27, .10);
  border-radius: 14px;
  background: #f7f5ef;
  color: #10513f;
  font-size: 13px;
  font-weight: 700;
}

.lifeos-duration-toggle span:last-child {
  color: #6b746f;
  font-size: 12px;
  font-weight: 600;
}

.lifeos-skip-scheduling {
  margin-top: -8px;
  border: 0;
  border-radius: 14px;
  background: #eeece5;
  color: #10513f;
  font-size: 13px;
  font-weight: 700;
}

@media (min-width: 721px) {
  .lifeos-add-kind-backdrop {
    place-items: center;
    padding: 24px;
  }

  .lifeos-add-kind-picker {
    padding: 14px 18px 20px;
    border-radius: 24px;
  }

  .lifeos-add-kind-handle { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  .lifeos-add-kind-picker,
  .lifeos-add-kind-option,
  .lifeos-task-more-options {
    animation: none !important;
    transition: none !important;
  }
}
`;

function readText(element: Element): string {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function writeText(element: Element | null | undefined, value: string): void {
  if (element && element.textContent !== value) element.textContent = value;
}

function firstVisible<T extends HTMLElement>(items: T[]): T | null {
  return items.find((item) => item.getClientRects().length > 0) ?? items[0] ?? null;
}

function genericAddButton(target: EventTarget | null): HTMLButtonElement | null {
  if (!(target instanceof Element)) return null;
  const button = target.closest<HTMLButtonElement>("button");
  if (!button) return null;
  if (button.matches(".sidebar-add, .mobile-quick-add, .desktop-web-tool-primary")) return button;
  if (button.closest(".today-view") && button.classList.contains("add-button") && readText(button).includes("add item")) {
    return button;
  }
  return null;
}

function todoNavigationButton(): HTMLButtonElement | null {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>(".primary-nav .nav-item")];
  return firstVisible(buttons.filter((button) => readText(button) === "to do"));
}

function todoAddButton(): HTMLButtonElement | null {
  return firstVisible([...document.querySelectorAll<HTMLButtonElement>("[data-todo-add='true']")]);
}

function setCheckbox(input: HTMLInputElement, checked: boolean): void {
  if (input.checked === checked) return;
  input.checked = checked;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function setRadio(input: HTMLInputElement): void {
  if (input.checked) return;
  input.checked = true;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

export function AddFlowEnhancer() {
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLElement | null>(null);
  const sourceButton = useRef<HTMLButtonElement | null>(null);
  const restorePickerFocus = useRef(true);
  const bypassNextGenericClick = useRef(false);
  const activeTaskPreset = useRef<TaskPreset | null>(null);
  const launchingTaskPreset = useRef<TaskPreset | null>(null);

  const openTaskEditor = useCallback((preset: TaskPreset) => {
    activeTaskPreset.current = preset;
    launchingTaskPreset.current = preset;

    const tryOpen = (attempt = 0) => {
      const add = todoAddButton();
      if (add) {
        add.click();
        launchingTaskPreset.current = null;
        return;
      }
      if (attempt < 18) window.requestAnimationFrame(() => tryOpen(attempt + 1));
      else launchingTaskPreset.current = null;
    };

    const direct = todoAddButton();
    if (direct) {
      direct.click();
      launchingTaskPreset.current = null;
      return;
    }

    todoNavigationButton()?.click();
    window.requestAnimationFrame(() => tryOpen());
  }, []);

  const choosePreset = useCallback((preset: AddPreset) => {
    restorePickerFocus.current = false;
    setPickerOpen(false);

    if (preset === "event") {
      activeTaskPreset.current = null;
      const original = sourceButton.current;
      sourceButton.current = null;
      const source = original?.classList.contains("desktop-web-tool-primary")
        ? document.querySelector<HTMLButtonElement>(".sidebar-add") ?? original
        : original;
      if (!source || !document.contains(source)) return;
      bypassNextGenericClick.current = true;
      source.click();
      return;
    }

    sourceButton.current = null;
    openTaskEditor(preset);
  }, [openTaskEditor]);

  useEffect(() => {
    const style = document.createElement("style");
    style.id = "lifeos-simple-add-flow-styles";
    style.textContent = STYLES;
    document.head.appendChild(style);

    const handleClick = (event: MouseEvent) => {
      const target = event.target;

      if (target instanceof Element) {
        const todoAdd = target.closest<HTMLButtonElement>("[data-todo-add='true']");
        if (todoAdd) {
          activeTaskPreset.current = launchingTaskPreset.current ?? "task";
          return;
        }
      }

      const generic = genericAddButton(target);
      if (!generic) return;
      if (bypassNextGenericClick.current) {
        bypassNextGenericClick.current = false;
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      sourceButton.current = generic;
      restorePickerFocus.current = true;
      setPickerOpen(true);
    };

    document.addEventListener("click", handleClick, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      style.remove();
    };
  }, []);

  useEffect(() => {
    if (!pickerOpen) return;
    const picker = pickerRef.current;
    if (!picker) return;

    const previousFocus = sourceButton.current
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const focusableSelector = [
      "button:not([disabled])",
      "a[href]",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");
    const focusable = Array.from(picker.querySelectorAll<HTMLElement>(focusableSelector));
    (focusable[0] ?? picker).focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setPickerOpen(false);
        return;
      }
      if (event.key !== "Tab") return;

      const items = Array.from(picker.querySelectorAll<HTMLElement>(focusableSelector));
      if (items.length === 0) {
        event.preventDefault();
        picker.focus();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!picker.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (restorePickerFocus.current && previousFocus && document.contains(previousFocus)) previousFocus.focus();
    };
  }, [pickerOpen]);

  useEffect(() => {
    let frame = 0;
    let hadSheet = false;

    const enhanceTaskForm = (sheet: HTMLElement, form: HTMLFormElement) => {
      const heading = sheet.querySelector<HTMLElement>(".sheet-header h2");
      const headingText = heading?.textContent?.trim().toLowerCase() ?? "";
      const isTaskForm = Boolean(form.querySelector("select[name='priority']"));
      const editing = headingText.startsWith("edit ");
      if (!isTaskForm || editing) return;

      const preset = activeTaskPreset.current ?? "task";
      sheet.dataset.lifeosTaskPreset = preset;

      if (preset === "shopping") {
        writeText(heading, "New shopping item");
        const titleInput = form.querySelector<HTMLInputElement>("input[name='title']");
        if (titleInput) titleInput.placeholder = "What do you need to buy?";
        writeText(titleInput?.closest("label")?.querySelector<HTMLElement>(":scope > span"), "Item");
      }

      if (form.dataset.lifeosTaskDefaults !== "true") {
        form.dataset.lifeosTaskDefaults = "true";
        form.dataset.lifeosTaskDetails = "collapsed";
        const plan = form.querySelector<HTMLInputElement>("input[name='planNow']");
        if (plan) setCheckbox(plan, false);
        if (preset === "shopping") {
          const optional = form.querySelector<HTMLInputElement>("input[name='schedulingType'][value='optional']");
          if (optional) setRadio(optional);
        }
      }

      const advanced: Array<HTMLElement | null> = [
        form.querySelector<HTMLElement>(".form-row.form-row-three"),
        form.querySelector<HTMLInputElement>("input[name='planNow']")?.closest<HTMLElement>("label") ?? null,
        form.querySelector<HTMLElement>("fieldset.scheduling-type"),
        form.querySelector<HTMLTextAreaElement>("textarea[name='notes']")?.closest<HTMLElement>("label") ?? null,
      ];
      advanced.forEach((element) => {
        if (element) element.dataset.lifeosAdvancedField = "true";
      });

      let toggle = form.querySelector<HTMLButtonElement>(".lifeos-task-more-options");
      if (!toggle) {
        toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "lifeos-task-more-options";
        toggle.textContent = "More options";
        toggle.addEventListener("click", () => {
          const expanded = form.dataset.lifeosTaskDetails === "expanded";
          form.dataset.lifeosTaskDetails = expanded ? "collapsed" : "expanded";
          writeText(toggle, expanded ? "More options" : "Hide extra options");
        });
        form.querySelector(".form-actions")?.before(toggle);
      }
    };

    const submitWithoutScheduling = (sheet: HTMLElement) => {
      const edit = [...sheet.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => readText(button).includes("edit details"));
      if (!edit) return;
      edit.click();

      const retry = (attempt = 0) => {
        const form = document.querySelector<HTMLFormElement>(".add-sheet .item-form");
        if (!form) {
          if (attempt < 18) window.requestAnimationFrame(() => retry(attempt + 1));
          return;
        }
        const plan = form.querySelector<HTMLInputElement>("input[name='planNow']");
        if (plan) setCheckbox(plan, false);
        const submit = [...form.querySelectorAll<HTMLButtonElement>("button[type='submit']")]
          .find((button) => readText(button).includes("review"));
        submit?.click();
      };

      window.requestAnimationFrame(() => retry());
    };

    const enhanceTaskReview = (sheet: HTMLElement) => {
      const heading = sheet.querySelector<HTMLElement>("h2");
      if (!heading) return;
      const headingText = readText(heading);
      if (!headingText.includes("add task") && !headingText.includes("add shopping item")) return;

      const preset = activeTaskPreset.current ?? "task";
      if (preset === "shopping") {
        writeText(heading, "Add shopping item");
        const previewLabel = [...sheet.querySelectorAll<HTMLElement>("small")]
          .find((item) => item.textContent?.trim() === "New task");
        writeText(previewLabel, "Shopping item");
      }

      const durationHeading = [...sheet.querySelectorAll<HTMLElement>("h3")]
        .find((item) => item.textContent?.trim().toLowerCase() === "how long will it take?");
      if (!durationHeading) return;

      const question = durationHeading.parentElement;
      if (!(question instanceof HTMLElement)) return;
      question.dataset.lifeosDurationQuestion = "true";

      const primary = [...sheet.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => readText(button).includes("create task") || readText(button).includes("add item"));
      const required = Boolean(primary?.disabled);
      sheet.dataset.lifeosDurationRequired = String(required);

      const helper = durationHeading.nextElementSibling;
      if (helper instanceof HTMLElement) {
        writeText(
          helper,
          required
            ? "Only needed because Find time is on. Choose one, or save without scheduling."
            : "Optional. Add it only if you want LifeOS to use it for planning.",
        );
      }

      let durationToggle = sheet.querySelector<HTMLButtonElement>(".lifeos-duration-toggle");
      if (!durationToggle) {
        durationToggle = document.createElement("button");
        durationToggle.type = "button";
        durationToggle.className = "lifeos-duration-toggle";
        durationToggle.innerHTML = "<span>Duration</span><span>Optional</span>";
        durationToggle.addEventListener("click", () => {
          sheet.dataset.lifeosDurationExpanded = sheet.dataset.lifeosDurationExpanded === "true" ? "false" : "true";
        });
        question.before(durationToggle);
      }

      const selected = question.querySelector<HTMLElement>("button[data-selected='true'] span")?.textContent?.trim();
      writeText(
        durationToggle.querySelector<HTMLElement>("span:last-child"),
        selected || (required ? "Choose or skip" : "Optional"),
      );

      const oldHint = [...sheet.querySelectorAll<HTMLElement>("p")]
        .find((item) => item.textContent?.trim() === "Choose a duration to continue.");
      if (oldHint) oldHint.style.display = "none";

      let skip = sheet.querySelector<HTMLButtonElement>(".lifeos-skip-scheduling");
      if (required && !skip) {
        skip = document.createElement("button");
        skip.type = "button";
        skip.className = "lifeos-skip-scheduling";
        skip.textContent = "Save without finding time";
        skip.addEventListener("click", () => submitWithoutScheduling(sheet));
        question.after(skip);
      }
      if (!required && skip) skip.remove();

      if (preset === "shopping" && primary && readText(primary).includes("create task")) {
        writeText(primary, "Add item");
      }
    };

    const enhance = () => {
      frame = 0;
      const sheets = [...document.querySelectorAll<HTMLElement>(".add-sheet")];
      const sheet = sheets[sheets.length - 1] ?? null;
      if (!sheet) {
        if (hadSheet) {
          hadSheet = false;
          activeTaskPreset.current = null;
          launchingTaskPreset.current = null;
        }
        return;
      }

      hadSheet = true;
      const form = sheet.querySelector<HTMLFormElement>("form.item-form");
      if (form) enhanceTaskForm(sheet, form);
      else enhanceTaskReview(sheet);
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(enhance);
    };

    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "data-selected"],
    });
    schedule();

    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  if (!pickerOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="lifeos-add-kind-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          setPickerOpen(false);
        }
      }}
    >
      <section
        ref={pickerRef}
        className="lifeos-add-kind-picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lifeos-add-kind-title"
        tabIndex={-1}
      >
        <div className="lifeos-add-kind-handle" aria-hidden="true" />
        <header className="lifeos-add-kind-header">
          <div>
            <h2 id="lifeos-add-kind-title">What are you adding?</h2>
            <p>Pick one. You can add extra details after.</p>
          </div>
          <button
            type="button"
            className="lifeos-add-kind-close"
            aria-label="Close"
            onClick={() => {
              setPickerOpen(false);
            }}
          >
            <X aria-hidden="true" size={22} />
          </button>
        </header>

        <div className="lifeos-add-kind-options">
          <button type="button" className="lifeos-add-kind-option" onClick={() => choosePreset("event")}>
            <span><CalendarPlus aria-hidden="true" size={23} /></span>
            <span className="lifeos-add-kind-copy"><strong>Event</strong><small>Something happening at a specific time</small></span>
            <span className="lifeos-add-kind-chevron" aria-hidden="true">›</span>
          </button>
          <button type="button" className="lifeos-add-kind-option" onClick={() => choosePreset("task")}>
            <span><CheckSquare2 aria-hidden="true" size={23} /></span>
            <span className="lifeos-add-kind-copy"><strong>Task</strong><small>Something you need to get done</small></span>
            <span className="lifeos-add-kind-chevron" aria-hidden="true">›</span>
          </button>
          <button type="button" className="lifeos-add-kind-option" onClick={() => choosePreset("shopping")}>
            <span><ShoppingBag aria-hidden="true" size={23} /></span>
            <span className="lifeos-add-kind-copy"><strong>Shopping item</strong><small>Something you need to buy</small></span>
            <span className="lifeos-add-kind-chevron" aria-hidden="true">›</span>
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
