import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import "./globals.css";
import "./native-mobile.css";
import "./neural-voice.css";
import "./ios26-glass.css";
import "./ios26-interactions.css";
import "./ios26-gestures.css";
import "./liquid-nav-reference.css";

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
            let drag = null;
            let keyboardDrag = null;

            const reset = (sheet) => {
              sheet.removeAttribute("data-lifeos-dragging");
              sheet.style.removeProperty("transform");
              sheet.style.removeProperty("transition");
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

              const header = target?.closest?.(".add-sheet .sheet-header");
              if (!header || target?.closest?.("button, input, select, textarea, a")) return;
              const sheet = header.closest(".add-sheet");
              if (!sheet) return;
              drag = { sheet, pointerId: event.pointerId, startY: event.clientY, lastY: event.clientY, startAt: performance.now() };
              sheet.setAttribute("data-lifeos-dragging", "true");
              sheet.style.transition = "none";
              header.setPointerCapture?.(event.pointerId);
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
              const delta = Math.max(0, event.clientY - drag.startY);
              drag.lastY = event.clientY;
              const eased = delta < 140 ? delta : 140 + (delta - 140) * .42;
              drag.sheet.style.transform = "translate3d(0," + eased + "px,0) scale(" + Math.max(.982, 1 - eased / 18000) + ")";
              const backdrop = drag.sheet.closest(".sheet-backdrop");
              if (backdrop) backdrop.style.opacity = String(Math.max(.18, 1 - eased / 430));
            }, { passive: true });

            const finish = (event) => {
              if (keyboardDrag?.pointerId === event.pointerId) keyboardDrag = null;
              if (!drag || drag.pointerId !== event.pointerId) return;
              const current = drag;
              drag = null;
              const delta = Math.max(0, current.lastY - current.startY);
              const elapsed = Math.max(1, performance.now() - current.startAt);
              const velocity = delta / elapsed;
              const dismiss = delta > 96 || velocity > .7;
              const backdrop = current.sheet.closest(".sheet-backdrop");

              if (!dismiss) {
                current.sheet.style.transition = "transform 320ms cubic-bezier(.2,.9,.2,1.08)";
                current.sheet.style.transform = "translate3d(0,0,0) scale(1)";
                if (backdrop) {
                  backdrop.style.transition = "opacity 220ms ease";
                  backdrop.style.opacity = "1";
                }
                window.setTimeout(() => reset(current.sheet), 330);
                return;
              }

              current.sheet.style.transition = "transform 230ms cubic-bezier(.32,.72,.2,1)";
              current.sheet.style.transform = "translate3d(0,105dvh,0) scale(.98)";
              if (backdrop) {
                backdrop.style.transition = "opacity 190ms ease";
                backdrop.style.opacity = "0";
              }
              window.setTimeout(() => {
                window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
                reset(current.sheet);
              }, 205);
            };

            document.addEventListener("pointerup", finish, { passive: true });
            document.addEventListener("pointercancel", finish, { passive: true });
          })();`}
        </Script>
        {children}
      </body>
    </html>
  );
}
