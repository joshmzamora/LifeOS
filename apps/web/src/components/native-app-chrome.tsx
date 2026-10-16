"use client";

import { useEffect } from "react";
import { installNativeAppChrome } from "@/lib/pwa/native-app-chrome-runtime";

export function NativeAppChrome() {
  useEffect(() => installNativeAppChrome(), []);
  return <span className="lifeos-edge-back-indicator" aria-hidden="true" />;
}
