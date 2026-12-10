/**
 * Only root stylesheet importer, early theme/standalone detection and metadata owner.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import { NativeAppChrome } from "@/components/native-app-chrome";
import { NativeSheetGestures } from "@/components/native-sheet-gestures";
import { PROFILE_STORAGE_PREFIX } from "@/lib/storage/profile-storage";
import { dallasSolarTheme } from "@/lib/preferences/solar-appearance";
import { configuredPersonalProfileId } from "@/lib/personalization/personal-profile";
import { APPLE_STARTUP_IMAGES } from "./apple-startup-images";
import "./lifeos.css";

// One solar function for first paint and the hydrated app avoids a theme flash.
const APPEARANCE_INIT = `(() => {
  const dallasSolarTheme = (${dallasSolarTheme.toString()});
  try {
    const selected = (localStorage.getItem("lifeos.personal-profile.v1") ?? ${JSON.stringify(configuredPersonalProfileId() ?? "none")}).trim().toLowerCase();
    const profile = ["joel", "arav", "none", "off", "disabled", "false"].includes(selected) ? (["off", "disabled", "false"].includes(selected) ? "none" : selected) : "josh";
    const value = localStorage.getItem(${JSON.stringify(PROFILE_STORAGE_PREFIX)} + profile + ".v1:lifeos.appearance.v1") ?? (profile === "josh" ? localStorage.getItem("lifeos.appearance.v1") : null);
    const appearance = value === "light" || value === "dark" || value === "system" || value === "sunset" ? value : "sunset";
    const resolved = appearance === "sunset" ? dallasSolarTheme(new Date())
      : appearance === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : appearance;
    const root = document.documentElement;
    root.dataset.lifeosProfile = profile;
    root.dataset.lifeosAppearance = appearance;
    root.dataset.lifeosTheme = resolved;
    root.style.colorScheme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolved === "dark" ? "#0b0b0d" : "#f4f4f1");
  } catch {}
})();`;

export const metadata: Metadata = {
  title: {
    default: "LifeOS",
    template: "%s | LifeOS",
  },
  description: "A calm, AI-independent schedule for your actual life.",
  applicationName: "LifeOS",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "LifeOS",
    // Launch frame per iPhone size and theme (scripts/generate-launch-images.mjs).
    startupImage: APPLE_STARTUP_IMAGES,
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
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content="#0b0b0d" />
        <Script id="lifeos-appearance-init" strategy="beforeInteractive">
          {APPEARANCE_INIT}
        </Script>
      </head>
      <body>
        <Script id="lifeos-mobile-app-mode" strategy="beforeInteractive">
          {`(() => {
            const ua = navigator.userAgent;
            const appleMobile = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
            const androidOrTablet = /Android|Tablet|Silk|Kindle/i.test(ua) || (/CrOS/i.test(ua) && matchMedia("(pointer: coarse)").matches);
            const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
            document.documentElement.dataset.lifeosMobileBrowser = String((appleMobile || androidOrTablet) && !standalone);
            document.documentElement.dataset.lifeosStandalone = String(standalone);
            const desktop = matchMedia("(min-width: 900px)");
            const syncDesktop = () => {
              if (desktop.matches && !standalone) document.documentElement.dataset.lifeosDesktopWeb = "true";
              else delete document.documentElement.dataset.lifeosDesktopWeb;
            };
            syncDesktop();
            desktop.addEventListener("change", syncDesktop);
          })();`}
        </Script>
        <NativeSheetGestures />
        <NativeAppChrome />
        {children}
      </body>
    </html>
  );
}
