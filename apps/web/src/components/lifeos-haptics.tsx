"use client";

import { useEffect } from "react";
import { hapticKindForControl, isStationaryTap, playHaptic, touchActionTarget, type TouchPoint } from "@/lib/haptics";

/** One delegated listener also covers retained tabs, lazy views, dialogs and portals. */
export function LifeOSHaptics() {
  useEffect(() => {
    let press: ({ pointerId: number; control: HTMLElement } & TouchPoint) | null = null;
    const onDown = (event: PointerEvent) => {
      press = null;
      if (event.pointerType !== "touch" || !event.isPrimary || event.button !== 0) return;
      const control = touchActionTarget(event.target);
      if (control) press = { pointerId: event.pointerId, control, x: event.clientX, y: event.clientY, time: event.timeStamp };
    };
    const onUp = (event: PointerEvent) => {
      const start = press;
      press = null;
      if (!start || event.pointerType !== "touch" || event.pointerId !== start.pointerId
        || !isStationaryTap(start, { x: event.clientX, y: event.clientY, time: event.timeStamp })
        || !(event.target instanceof Node) || !start.control.contains(event.target)) return;
      const kind = hapticKindForControl(start.control);
      if (kind) playHaptic(kind);
    };
    const cancel = () => { press = null; };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", cancel, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", cancel, true);
    };
  }, []);
  return null;
}
