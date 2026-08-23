"use client";

import type { ReactNode } from "react";
import { DesktopCalendarDayWindow } from "@/components/desktop-calendar-day-window";

export default function Template({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <>
      <DesktopCalendarDayWindow />
      {children}
    </>
  );
}
