/** A mouse resting on a button that is only an icon shows its name, as computers do. The name is the one screen
 * readers already have. Fingers never see it, and it follows a button whose name changes. */
export function installIconTitles(): () => void {
  const onOver = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
    const control = event.target.closest<HTMLElement>("button[aria-label], a[aria-label], summary[aria-label]");
    if (!control || control.textContent?.trim() || (control.title && control.dataset.iconTitle === undefined)) return;
    control.title = control.getAttribute("aria-label")!;
    control.dataset.iconTitle = "";
  };
  document.addEventListener("pointerover", onOver, { passive: true });
  return () => document.removeEventListener("pointerover", onOver);
}
