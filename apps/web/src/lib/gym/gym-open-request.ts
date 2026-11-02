/** Retain a first-open tap while the Gym bundle and its event listener load. */
export const OPEN_GYM_EVENT = "lifeos:open-gym";

export type GymOpenRequest = { routineId?: string };
let pending: GymOpenRequest | null = null;

export function requestGymOpen(routineId?: string): void {
  pending = routineId ? { routineId } : {};
  window.dispatchEvent(new CustomEvent<GymOpenRequest>(OPEN_GYM_EVENT, { detail: pending }));
}

export function takePendingGymOpen(): GymOpenRequest | null {
  const request = pending;
  pending = null;
  return request;
}
