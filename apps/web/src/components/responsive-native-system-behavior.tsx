"use client";

import { useEffect, useState } from "react";
import { NativeSystemBehavior } from "@/components/native-system-behavior";

const TOUCH_QUERY = "(max-width: 1024px)";

export function ResponsiveNativeSystemBehavior() {
  const [touchActive, setTouchActive] = useState(false);

  useEffect(() => {
    if (document.documentElement.dataset.lifeosStandalone !== "true") return;

    const media = window.matchMedia(TOUCH_QUERY);
    const sync = () => setTouchActive(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  return touchActive ? <NativeSystemBehavior /> : null;
}
