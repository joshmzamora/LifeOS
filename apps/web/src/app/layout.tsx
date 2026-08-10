import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import { NativeAppChrome } from "@/components/native-app-chrome";
import "./globals.css";
import "./native-mobile.css";
import "./neural-voice.css";
import "./ios26-glass.css";
import "./ios26-interactions.css";
import "./ios26-gestures.css";
import "./liquid-nav-reference.css";
import "./native-app-polish.css";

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
  maximumScale: 1,
  userScalable: false,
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

            // The server ships a locked viewport so an installed PWA never gets
            // one bad legacy-layout frame. Restore normal zoom immediately when
            // LifeOS is opened as a regular browser tab.
            if (!standalone) {
              const viewport = document.querySelector('meta[name="viewport"]');
              viewport?.setAttribute("content", "width=device-width, initial-scale=1, viewport-fit=cover");
            }
          })();`}
        </Script>
        <Script id="lifeos-standalone-viewport-lock" strategy="beforeInteractive">
          {`(() => {
            const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
            if (!standalone) return;

            const LOCKED_VIEWPORT = "width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";
            const NUDGE_VIEWPORT = "width=device-width, initial-scale=1.0001, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";
            const viewport = document.querySelector('meta[name="viewport"]');
            viewport?.setAttribute("content", LOCKED_VIEWPORT);

            let healthyWidth = window.innerWidth;
            let repairing = false;
            let repairTimer = 0;
            const RELOAD_GUARD = "lifeos:viewport-reload-at";

            const visualScale = () => window.visualViewport?.scale || 1;
            const visualWidth = () => window.visualViewport?.width || window.innerWidth;
            const isHealthy = () => {
              const scale = visualScale();
              const widthDrift = window.innerWidth > healthyWidth + 24;
              const visualDrift = visualWidth() > healthyWidth + 24;
              return scale > 0.985 && scale < 1.015 && !widthDrift && !visualDrift;
            };

            const rememberHealthyWidth = () => {
              if (!isHealthy()) return;
              healthyWidth = window.innerWidth;
              document.documentElement.style.setProperty("--lifeos-healthy-viewport-width", healthyWidth + "px");
            };

            const hardReloadOnce = () => {
              const now = Date.now();
              const previous = Number(sessionStorage.getItem(RELOAD_GUARD) || 0);
              if (now - previous < 8000) return;
              sessionStorage.setItem(RELOAD_GUARD, String(now));
              location.reload();
            };

            const repairViewport = () => {
              if (repairing || isHealthy()) {
                rememberHealthyWidth();
                return;
              }
              repairing = true;
              if (repairTimer) window.clearTimeout(repairTimer);

              // WebKit has an active standalone-PWA bug where resume can fall
              // back to a 980px legacy viewport. Mutating the viewport twice
              // forces WebKit to recalculate the native device-width viewport.
              viewport?.setAttribute("content", NUDGE_VIEWPORT);
              document.documentElement.getBoundingClientRect();
              requestAnimationFrame(() => {
                viewport?.setAttribute("content", LOCKED_VIEWPORT);
                window.scrollTo(0, 0);
                repairTimer = window.setTimeout(() => {
                  viewport?.setAttribute("content", LOCKED_VIEWPORT);
                  repairing = false;
                  if (isHealthy()) rememberHealthyWidth();
                  else hardReloadOnce();
                }, 140);
              });
            };

            const blockZoomGesture = (event) => event.preventDefault();
            document.addEventListener("gesturestart", blockZoomGesture, { passive: false, capture: true });
            document.addEventListener("gesturechange", blockZoomGesture, { passive: false, capture: true });
            document.addEventListener("gestureend", blockZoomGesture, { passive: false, capture: true });

            const blockMultiTouchZoom = (event) => {
              if (event.touches && event.touches.length > 1) event.preventDefault();
            };
            document.addEventListener("touchstart", blockMultiTouchZoom, { passive: false, capture: true });
            document.addEventListener("touchmove", blockMultiTouchZoom, { passive: false, capture: true });
            document.addEventListener("touchend", () => window.setTimeout(repairViewport, 0), { passive: true, capture: true });

            const checkSoon = () => window.setTimeout(repairViewport, 40);
            window.addEventListener("pageshow", checkSoon);
            window.addEventListener("resize", checkSoon);
            window.addEventListener("orientationchange", () => window.setTimeout(() => {
              if (isHealthy()) rememberHealthyWidth();
              else repairViewport();
            }, 260));
            document.addEventListener("visibilitychange", () => {
              if (document.visibilityState === "visible") {
                window.setTimeout(repairViewport, 60);
                window.setTimeout(repairViewport, 320);
              }
            });
            window.visualViewport?.addEventListener("resize", checkSoon);

            requestAnimationFrame(() => {
              rememberHealthyWidth();
              repairViewport();
            });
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
              return active instanceof HTMLElement && active.matches(EDITABLE) ? active : null;
            };

            const snapBack = (current) => {
              const backdrop = current.sheet.closest(".sheet-backdrop");
              const distance = Math.max(0, current.lastY - current.startY);
              const duration = reducedMotion ? 0 : Math.min(360, 220 + distance * .55);
              current.sheet.style.transition = "transform " + duration + "ms cubic-bezier(.2,.9,.2,1.08)";
              current.sheet.style.transform = "translate3d(0,0,0) scale(1)";
              current.sheet.style.setProperty("--lifeos-sheet-drag-progress", "0");
              if (backdrop) {
                backdrop.style.transition = "opacity " + (reducedMotion ? 0 : Math.min(240, duration)) + "ms ease";
                backdrop.style.opacity = "1";
              }
              window.setTimeout(() => reset(current.sheet), duration + 12);
            };

            document.addEventListener("pointerdown", (event) => {
              if (document.documentElement.dataset.lifeosStandalone !== "true") return;
              if (event.pointerType === "mouse" && event.button !== 0) return;

              // Match iOS scrollDismissesKeyboard behavior: once a finger starts
              // scrolling app content outside the active editor, a short vertical
              // drag yields the screen back to content instead of keeping the
              // software keyboard pinned open.
              const editor = focusedEditor();
              const target = event.target;
              const scrollSurface = target?.closest?.(".workspace, .add-sheet");
              if (editor && scrollSurface && !target?.closest?.(EDITABLE)) {
                keyboardDrag = {
                  editor,
                  pointerId: event.pointerId,
                  startX: event.clientX,
                  startY: event.clientY,
                };
              }

              const sheet = target?.closest?.(".add-sheet");
              if (!sheet || target?.closest?.(INTERACTIVE)) return;
              const header = target?.closest?.(".add-sheet .sheet-header");
              const bounds = sheet.getBoundingClientRect();
              const inGrabZone = event.clientY >= bounds.top && event.clientY <= bounds.top + 48;
              if (!header && !inGrabZone) return;

              const now = performance.now();
              drag = {
                sheet,
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                lastX: event.clientX,
                lastY: event.clientY,
                previousY: event.clientY,
                previousAt: now,
                lastAt: now,
              };
              sheet.setAttribute("data-lifeos-dragging", "true");
              sheet.style.transition = "none";
              sheet.setPointerCapture?.(event.pointerId);
            }, { passive: true });

            document.addEventListener("pointermove", (event) => {
              if (keyboardDrag && keyboardDrag.pointerId === event.pointerId) {
                const deltaY = Math.abs(event.clientY - keyboardDrag.startY);
                const deltaX = Math.abs(event.clientX - keyboardDrag.startX);
                if (deltaY > 12 && deltaY > deltaX * 1.08) {
                  keyboardDrag.editor.blur();
                  keyboardDrag = null;
                }
              }

              if (!drag || drag.pointerId !== event.pointerId) return;
              const totalX = event.clientX - drag.startX;
              const totalY = event.clientY - drag.startY;
              if (Math.abs(totalX) > 10 && Math.abs(totalX) > Math.abs(totalY) * 1.15) {
                const current = drag;
                drag = null;
                snapBack(current);
                return;
              }

              event.preventDefault();
              const now = performance.now();
              drag.previousY = drag.lastY;
              drag.previousAt = drag.lastAt;
              drag.lastX = event.clientX;
              drag.lastY = event.clientY;
              drag.lastAt = now;

              const rawDelta = event.clientY - drag.startY;
              const resisted = rawDelta < 0
                ? Math.max(-14, rawDelta * .12)
                : rawDelta < 160
                  ? rawDelta
                  : 160 + (rawDelta - 160) * .35;
              const downward = Math.max(0, resisted);
              const sheetHeight = Math.max(1, drag.sheet.getBoundingClientRect().height);
              const progress = Math.min(1, downward / Math.max(300, sheetHeight * .45));
              drag.sheet.style.setProperty("--lifeos-sheet-drag-progress", String(progress));
              drag.sheet.style.transform = "translate3d(0," + resisted + "px,0) scale(" + Math.max(.978, 1 - downward / 16000) + ")";
              const backdrop = drag.sheet.closest(".sheet-backdrop");
              if (backdrop) backdrop.style.opacity = String(Math.max(.14, 1 - progress * .86));
            }, { passive: false });

            const finish = (event) => {
              if (keyboardDrag?.pointerId === event.pointerId) keyboardDrag = null;
              if (!drag || drag.pointerId !== event.pointerId) return;
              const current = drag;
              drag = null;

              const delta = Math.max(0, current.lastY - current.startY);
              const sampleMs = Math.max(1, current.lastAt - current.previousAt);
              const velocity = Math.max(0, (current.lastY - current.previousY) / sampleMs);
              const sheetHeight = Math.max(1, current.sheet.getBoundingClientRect().height);
              const threshold = Math.min(190, Math.max(112, sheetHeight * .18));
              const projected = delta + velocity * 190;
              const dismiss = projected >= threshold || (delta >= 48 && velocity >= .55);
              const backdrop = current.sheet.closest(".sheet-backdrop");

              if (!dismiss) {
                snapBack(current);
                return;
              }

              const duration = reducedMotion ? 0 : Math.max(165, Math.min(245, 235 - velocity * 45));
              current.sheet.style.transition = "transform " + duration + "ms cubic-bezier(.32,.72,.2,1)";
              current.sheet.style.transform = "translate3d(0,105dvh,0) scale(.975)";
              current.sheet.style.setProperty("--lifeos-sheet-drag-progress", "1");
              if (backdrop) {
                backdrop.style.transition = "opacity " + (reducedMotion ? 0 : Math.min(190, duration)) + "ms ease";
                backdrop.style.opacity = "0";
              }
              window.setTimeout(() => {
                window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
                reset(current.sheet);
              }, duration + 4);
            };

            const cancel = (event) => {
              if (keyboardDrag?.pointerId === event.pointerId) keyboardDrag = null;
              if (!drag || drag.pointerId !== event.pointerId) return;
              const current = drag;
              drag = null;
              snapBack(current);
            };

            document.addEventListener("pointerup", finish, { passive: true });
            document.addEventListener("pointercancel", cancel, { passive: true });
          })();`}
        </Script>
        <NativeAppChrome />
        {children}
      </body>
    </html>
  );
}
