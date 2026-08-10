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
            let drag = null;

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

            document.addEventListener("pointerdown", (event) => {
              if (document.documentElement.dataset.lifeosStandalone !== "true") return;
              if (event.pointerType === "mouse" && event.button !== 0) return;
              const header = event.target.closest?.(".add-sheet .sheet-header");
              if (!header || event.target.closest?.("button, input, select, textarea, a")) return;
              const sheet = header.closest(".add-sheet");
              if (!sheet) return;
              drag = { sheet, pointerId: event.pointerId, startY: event.clientY, lastY: event.clientY, startAt: performance.now() };
              sheet.setAttribute("data-lifeos-dragging", "true");
              sheet.style.transition = "none";
              header.setPointerCapture?.(event.pointerId);
            }, { passive: true });

            document.addEventListener("pointermove", (event) => {
              if (!drag || drag.pointerId !== event.pointerId) return;
              const delta = Math.max(0, event.clientY - drag.startY);
              drag.lastY = event.clientY;
              const eased = delta < 140 ? delta : 140 + (delta - 140) * .42;
              drag.sheet.style.transform = "translate3d(0," + eased + "px,0) scale(" + Math.max(.982, 1 - eased / 18000) + ")";
              const backdrop = drag.sheet.closest(".sheet-backdrop");
              if (backdrop) backdrop.style.opacity = String(Math.max(.18, 1 - eased / 430));
            }, { passive: true });

            const finish = (event) => {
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
