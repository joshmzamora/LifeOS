"use client";

import { useEffect } from "react";
import { installListMotion } from "@/lib/pwa/list-motion";
import { installSegmentMotion } from "@/lib/pwa/segment-motion";
import { installSheetMotion } from "@/lib/pwa/sheet-motion";

/** Motion every screen shares: sheets, lists and segmented controls. */
export function NativeMotion() {
  useEffect(() => {
    const stops = [installSheetMotion(), installListMotion(), installSegmentMotion()];
    return () => stops.forEach((stop) => stop());
  }, []);
  return null;
}
