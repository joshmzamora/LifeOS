import type { KeyboardEvent } from "react";

/** Arrow keys, Home and End for a `role="radiogroup"` of buttons: they move to an option and choose it.
 * Only the chosen option takes Tab (`tabIndex`), or the first when none is. */
export function onRadioKeys(event: KeyboardEvent<HTMLElement>): void {
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  const options = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const current = options.findIndex((option) => option.contains(event.target as Node));
  if (current < 0) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
    : (current + (["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 1) + options.length) % options.length;
  options[next].click();
  options[next].focus();
}
