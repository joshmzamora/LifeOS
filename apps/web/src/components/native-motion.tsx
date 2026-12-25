"use client";

import { useEffect } from "react";
import { installBurst } from "@/lib/pwa/burst";
import { installEntrances } from "@/lib/pwa/entrance";
import { installIconTitles } from "@/lib/pwa/icon-titles";
import { installListMotion } from "@/lib/pwa/list-motion";
import { installSegmentMotion } from "@/lib/pwa/segment-motion";
import { installSheetMotion } from "@/lib/pwa/sheet-motion";

/** Motion every screen shares: sheets, lists and segmented controls. Also names icons under a mouse. */
export function NativeMotion() {
  useEffect(() => {
    const stops = [installSheetMotion(), installListMotion(), installSegmentMotion(), installEntrances(), installBurst(), installIconTitles()];
    return () => stops.forEach((stop) => stop());
  }, []);
  return null;
}
