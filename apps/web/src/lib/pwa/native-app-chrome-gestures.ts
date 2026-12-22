export interface TaskSwipeGesture {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  previousX: number;
  lastAt: number;
  previousAt: number;
  row: HTMLElement;
  content: HTMLElement[];
  locked: boolean;
}

type CoalescedPointerEvent = PointerEvent & {
  getCoalescedEvents?: () => PointerEvent[];
};

export function latestPointerSample(event: PointerEvent): PointerEvent {
  const samples = (event as CoalescedPointerEvent).getCoalescedEvents?.();
  return samples && samples.length > 0 ? samples[samples.length - 1] : event;
}

export function interactiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element
    && Boolean(target.closest("button, a, input, select, textarea, [role='button'], [contenteditable='true']"));
}

export function clearTaskSwipeStyles(gesture: TaskSwipeGesture): void {
  gesture.content.forEach((element) => {
    element.style.removeProperty("transform");
    element.style.removeProperty("transition");
    element.style.removeProperty("will-change");
  });
  delete gesture.row.dataset.lifeosSwipeActive;
  delete gesture.row.dataset.lifeosSwipeDirection;
  delete gesture.row.dataset.lifeosSwipeCommitting;
  delete gesture.row.dataset.lifeosSwipeLeadingLabel;
  delete gesture.row.dataset.lifeosSwipeTrailingLabel;
}

export function finishTaskSwipeGesture(
  gesture: TaskSwipeGesture,
  commit: "toggle" | "edit" | null,
  reducedMotion: boolean,
): void {
  const direction = commit === "toggle" ? 1 : commit === "edit" ? -1 : 0;
  const duration = reducedMotion ? 0 : commit ? 115 : 170;
  const targetX = commit ? direction * 96 : 0;

  gesture.row.dataset.lifeosSwipeCommitting = commit ? "true" : "false";
  gesture.content.forEach((element) => {
    element.style.transition = duration > 0
      ? `transform ${duration}ms var(--ease)`
      : "none";
    element.style.transform = `translate3d(${targetX}px,0,0)`;
  });

  const actionDelay = commit && !reducedMotion ? 72 : 0;
  window.setTimeout(() => {
    if (commit === "toggle") {
      gesture.row.querySelector<HTMLButtonElement>('[data-lifeos-task-toggle="true"]')?.click();
    } else if (commit === "edit") {
      gesture.row.querySelector<HTMLButtonElement>('[data-lifeos-task-edit="true"], button[aria-label^="Edit "]')?.click();
    }
  }, actionDelay);

  window.setTimeout(() => {
    if (!gesture.row.isConnected) return;
    gesture.content.forEach((element) => {
      element.style.transition = reducedMotion ? "none" : "transform 150ms var(--ease)";
      element.style.transform = "translate3d(0,0,0)";
    });
    window.setTimeout(() => {
      if (gesture.row.isConnected) clearTaskSwipeStyles(gesture);
    }, reducedMotion ? 0 : 158);
  }, commit ? actionDelay + 44 : duration);
}
