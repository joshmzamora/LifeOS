/** Tide in the room: Apple's AR viewer with the model of its stage of growth (scripts/tide-usdz.py makes them). */
import type { OrcaStage } from "@/lib/suite/orca";

/** Kept by phones for good, so a changed model needs a new version. About 1 MB, loaded only by a tap. */
export const tideRoomModel = (stage: OrcaStage["id"]) => `/tide-room-${stage}-v1.usdz`;

/** iPhones and iPads say so when they can open one. The website's demo runs in a frame that may not. */
export function canSeeInRoom(): boolean {
  if (window.top !== window) return false;
  const { relList } = document.createElement("a");
  try { return relList?.supports?.("ar") ?? false; } catch { return false; }
}
