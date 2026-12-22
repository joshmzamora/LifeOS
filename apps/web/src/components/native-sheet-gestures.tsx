"use client";

import { useEffect } from "react";
import { installSheetMotion } from "@/lib/pwa/sheet-motion";

/** Pull-down and closing motion for every sheet. */
export function NativeSheetGestures() {
  useEffect(() => installSheetMotion(), []);
  return null;
}
