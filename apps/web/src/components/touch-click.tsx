"use client";

/**
 * iPhone's own light click, for a few buttons that finish something. Put it last inside the button.
 *
 * iPhone pages can't vibrate, but the phone clicks when a finger flips a real switch. This is an invisible
 * checkbox over the button that becomes a switch only while a tap is being delivered. A switch all the time
 * would flip on any lifted finger, also after a scroll, a swipe or a hold. A plain checkbox gets the same taps
 * as the button around it, so the button stays the one control: its click, name, state and hold are its own.
 */
import { useSyncExternalStore } from "react";
import { isTouchFeedbackEnabled, isTouchClickSupported, subscribeTouchFeedback } from "@/lib/haptics";

const on = () => isTouchClickSupported() && isTouchFeedbackEnabled();

export function TouchClick() {
  if (!useSyncExternalStore(subscribeTouchFeedback, on, () => false)) return null;
  return (
    <input type="checkbox" className="touch-click" tabIndex={-1} aria-hidden="true"
      // Between the finger's own events and the click it causes, which is when WebKit looks.
      onMouseUp={({ currentTarget }) => {
        currentTarget.setAttribute("switch", "");
        window.setTimeout(() => currentTarget.removeAttribute("switch"));
      }}
      // A text field still loses the focus, as with any button, but nothing hidden keeps it.
      onFocus={({ currentTarget }) => currentTarget.blur()} />
  );
}
