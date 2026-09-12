import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import { NativeAppChrome } from "@/components/native-app-chrome";
import "./globals.css";
import "./lifeos-ui.css";
import "./lifeos-ui-tablet.css";
import "./lifeos-item-editor-finish.css";
import "./mobile-dining-accessibility.css";
import "./lifeos-ui-compact-surfaces.css";
import "./lifeos-mobile-nav-finish.css";
import "./lifeos-todo-touch-finish.css";
import "./lifeos-ui-finish.css";
import "./lifeos-mobile-header-finish.css";

export const metadata: Metadata = {
  title: {
    default: "LifeOS",
    template: "%s | LifeOS",
  },
  description: "A calm, AI-independent schedule for your actual life.",
  applicationName: "LifeOS",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "LifeOS",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f4f1e8",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Script id="lifeos-mobile-app-mode" strategy="beforeInteractive">
          {`(() => {
            const ua = navigator.userAgent;
            const appleMobile = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
            const androidOrTablet = /Android|Tablet|Silk|Kindle/i.test(ua) || (/CrOS/i.test(ua) && matchMedia("(pointer: coarse)").matches);
            const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
            document.documentElement.dataset.lifeosMobileBrowser = String((appleMobile || androidOrTablet) && !standalone);
            document.documentElement.dataset.lifeosStandalone = String(standalone);
          })();`}
        </Script>
        <Script id="lifeos-native-sheet-gestures" strategy="afterInteractive">
          {`(() => {
            if (window.__lifeosNativeSheetGestures) return;
            window.__lifeosNativeSheetGestures = true;
            const EDITABLE = "input, textarea, select, [contenteditable='true']";
            const INTERACTIVE = "button, input, select, textarea, a, [contenteditable='true']";
            const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
            let drag = null;
            let keyboardDrag = null;

            const reset = (sheet) => {
              sheet.removeAttribute("data-lifeos-dragging");
              sheet.style.removeProperty("transform");
              sheet.style.removeProperty("transition");
              sheet.style.removeProperty("--lifeos-sheet-drag-progress");
              const backdrop = sheet.closest(".sheet-backdrop");
              if (backdrop) {
                backdrop.style.removeProperty("opacity");
                backdrop.style.removeProperty("transition");
              }
            };

            const focusedEditor = () => {
              const active = document.activeElement;
              return active instanceof Element ? active.closest(EDITABLE) : null;
            };

            const closeSheet = (sheet) => {
              const backdrop = sheet.closest(".sheet-backdrop");
              if (!backdrop) return;
              const close = backdrop.querySelector(".sheet-header button");
              if (close instanceof HTMLElement) close.click();
            };

            const shouldStartSheetDrag = (event, sheet) => {
              if (!(event.target instanceof Element)) return false;
              if (event.target.closest(INTERACTIVE)) return false;
              if (focusedEditor()) return false;
              const rect = sheet.getBoundingClientRect();
              return event.clientY - rect.top <= 84;
            };

            const onPointerDown = (event) => {
              if (event.pointerType === "mouse" || event.button !== 0) return;
              const sheet = event.target instanceof Element ? event.target.closest(".add-sheet") : null;
              if (!(sheet instanceof HTMLElement) || !shouldStartSheetDrag(event, sheet)) return;
              drag = {
                sheet,
                pointerId: event.pointerId,
                startY: event.clientY,
                currentY: event.clientY,
              };
              sheet.setPointerCapture?.(event.pointerId);
              sheet.dataset.lifeosDragging = "true";
            };

            const onPointerMove = (event) => {
              if (!drag || event.pointerId !== drag.pointerId) return;
              drag.currentY = event.clientY;
              const delta = Math.max(0, drag.currentY - drag.startY);
              const resisted = delta <= 28 ? delta : 28 + (delta - 28) * .56;
              const progress = Math.min(1, delta / 220);
              drag.sheet.style.transform = `translate3d(0, ${resisted}px, 0)`;
              drag.sheet.style.setProperty("--lifeos-sheet-drag-progress", String(progress));
              const backdrop = drag.sheet.closest(".sheet-backdrop");
              if (backdrop instanceof HTMLElement) backdrop.style.opacity = String(1 - progress * .35);
            };

            const finishDrag = (event, cancelled = false) => {
              if (!drag || event.pointerId !== drag.pointerId) return;
              const current = drag;
              drag = null;
              const delta = Math.max(0, current.currentY - current.startY);
              if (!cancelled && delta > 126) {
                closeSheet(current.sheet);
                reset(current.sheet);
                return;
              }
              if (!reducedMotion) {
                current.sheet.style.transition = "transform 180ms cubic-bezier(.2,.8,.2,1)";
                const backdrop = current.sheet.closest(".sheet-backdrop");
                if (backdrop instanceof HTMLElement) backdrop.style.transition = "opacity 180ms ease";
              }
              current.sheet.style.transform = "translate3d(0,0,0)";
              const backdrop = current.sheet.closest(".sheet-backdrop");
              if (backdrop instanceof HTMLElement) backdrop.style.opacity = "1";
              window.setTimeout(() => reset(current.sheet), reducedMotion ? 0 : 190);
            };

            const onTouchStart = (event) => {
              if (!document.documentElement.dataset.lifeosKeyboard || document.documentElement.dataset.lifeosKeyboard !== "true") return;
              if (event.touches.length !== 1) return;
              const target = event.target instanceof Element ? event.target.closest(EDITABLE) : null;
              if (!target) return;
              keyboardDrag = { startY: event.touches[0].clientY, currentY: event.touches[0].clientY, target };
            };

            const onTouchMove = (event) => {
              if (!keyboardDrag || event.touches.length !== 1) return;
              keyboardDrag.currentY = event.touches[0].clientY;
            };

            const onTouchEnd = () => {
              if (!keyboardDrag) return;
              const delta = keyboardDrag.currentY - keyboardDrag.startY;
              const target = keyboardDrag.target;
              keyboardDrag = null;
              if (delta > 56 && target === document.activeElement && target instanceof HTMLElement) target.blur();
            };

            addEventListener("pointerdown", onPointerDown, { passive: true });
            addEventListener("pointermove", onPointerMove, { passive: true });
            addEventListener("pointerup", (event) => finishDrag(event), { passive: true });
            addEventListener("pointercancel", (event) => finishDrag(event, true), { passive: true });
            addEventListener("touchstart", onTouchStart, { passive: true });
            addEventListener("touchmove", onTouchMove, { passive: true });
            addEventListener("touchend", onTouchEnd, { passive: true });
          })();`}
        </Script>
        <NativeAppChrome />
        {children}
      </body>
    </html>
  );
}
