"use client";

import { useEffect, useState } from "react";
import { clearPendingGymOpen, hasPendingGymOpen, OPEN_GYM_EVENT } from "@/lib/gym/gym-open-request";
import { viewLoaders } from "@/lib/navigation/view-preload";
import { gymSurfaceDesktopStyles as desktopStyles, gymAppPolishStyles as appStyles } from "@/components/lifeos-style-classes";

type Logger = Awaited<ReturnType<typeof viewLoaders.GymSurface>>["GymSurface"];

/** The plan can stand alone. Once opened, retain the logger and its drafts
 * even when the log closes. Its runtime consumes the queued action once. */
export function EmbeddedGymSurface() {
  const [Surface, setSurface] = useState<Logger | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (Surface) return;
    let active = true;
    let loading = false;
    let timer: number | undefined;
    const open = () => {
      if (loading || !hasPendingGymOpen()) return;
      loading = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMessage("Opening workout log…"), 150);
      void viewLoaders.GymSurface().then(module => {
        if (active) setSurface(() => module.GymSurface);
      }, () => {
        if (!active) return;
        loading = false;
        window.clearTimeout(timer);
        clearPendingGymOpen();
        setMessage("Couldn’t open the workout log. Tap again to retry.");
        timer = window.setTimeout(() => setMessage(""), 4000);
      });
    };
    window.addEventListener(OPEN_GYM_EVENT, open);
    // A shortcut may have requested a workout before this tab mounted.
    if (hasPendingGymOpen()) open();
    return () => {
      active = false;
      setMessage("");
      window.clearTimeout(timer);
      window.removeEventListener(OPEN_GYM_EVENT, open);
    };
  }, [Surface]);

  if (!Surface) return message ? <div className="lifeos-toast" role="status">{message}</div> : null;
  return (
    <div className={`${desktopStyles.desktopGym} ${appStyles.gymApp}`}>
      <Surface locationSettingsEnabled={false} locationAutoOpenEnabled={false} />
    </div>
  );
}
