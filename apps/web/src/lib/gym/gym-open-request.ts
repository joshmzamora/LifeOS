/** Retain a first-open tap while the Gym bundle and its event listener load. */
export const OPEN_GYM_EVENT = "lifeos:open-gym";

export type GymOpenRequest = { routineId?: string };
let pending: GymOpenRequest | null = null;

function discardWhenLeavingGym(event: Event): void {
  if (event.type === "lifeos:core-view-changed") {
    if ((event as CustomEvent<string>).detail !== "utd") clearPendingGymOpen();
  } else if (window.location.hash !== "#gym") {
    clearPendingGymOpen();
  }
}

function watchGymNavigation(): void {
  window.addEventListener("lifeos:core-view-changed", discardWhenLeavingGym);
  window.addEventListener("lifeos:utd-route", discardWhenLeavingGym);
  window.addEventListener("popstate", discardWhenLeavingGym);
}

export function clearPendingGymOpen(): void {
  pending = null;
  window.removeEventListener("lifeos:core-view-changed", discardWhenLeavingGym);
  window.removeEventListener("lifeos:utd-route", discardWhenLeavingGym);
  window.removeEventListener("popstate", discardWhenLeavingGym);
}

export function requestGymOpen(routineId?: string): void {
  pending = routineId ? { routineId } : {};
  watchGymNavigation();
  window.dispatchEvent(new CustomEvent<GymOpenRequest>(OPEN_GYM_EVENT, { detail: pending }));
}

export function takePendingGymOpen(): GymOpenRequest | null {
  const request = pending;
  clearPendingGymOpen();
  return request;
}
