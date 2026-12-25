/**
 * Only root stylesheet importer, early theme/standalone detection and metadata owner.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { NativeAppChrome } from "@/components/native-app-chrome";
import { NativeMotion } from "@/components/native-motion";
import { DEFAULT_ICON, ICON_COLOR_IDS, ICON_STYLE_IDS } from "@/lib/brand/mark";
import { installMetadata } from "@/lib/brand/manifest";
import { FRONT_DOOR_KEY, ICON_KEY, OPENED_KEY } from "@/lib/brand/front-door-keys";
import { PROFILE_STORAGE_PREFIX, deviceLinkKey } from "@/lib/storage/profile-storage";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { dallasSolarTheme } from "@/lib/preferences/solar-appearance";
import { startingProfileId } from "@/lib/personalization/personal-profile";
import { adoptProfileBridge, readProfileWorkspaceBridge, WORKSPACE_BRIDGE_COOKIE } from "@/lib/storage/profile-workspace-bridge";
import { WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace-identity";
import "./lifeos.css";

/** Set before the first paint, or a computer would open in blue and turn into its own colors. */
const LOOK_ATTRIBUTES = ([["lifeosAccent", "accent"], ["lifeosText", "textSize"], ["lifeosLettering", "lettering"], ["lifeosCorners", "corners"], ["lifeosMotion", "motion"]] as const)
  .map(([name, key]) => [name, key, DEFAULT_PREFERENCES[key]]);
// One solar function for first paint and the hydrated app avoids a theme flash.
const APPEARANCE_INIT = `(() => {
  // The Worker build wraps every inner function in this helper, also in the copy below.
  const __name = (named) => named;
  const dallasSolarTheme = (${dallasSolarTheme.toString()});
  const startingProfileId = (${startingProfileId.toString()});
  const readProfileWorkspaceBridge = (${readProfileWorkspaceBridge.toString()});
  const adoptProfileBridge = (${adoptProfileBridge.toString()});
  let profile = "none";
  try {
    try { adoptProfileBridge(localStorage, readProfileWorkspaceBridge(document.cookie, ${JSON.stringify(WORKSPACE_BRIDGE_COOKIE)}, ${WORKSPACE_ID_PATTERN})); } catch {}
    const selected = startingProfileId(localStorage).trim().toLowerCase();
    // The same reading of a saved choice as resolvePersonalProfile.
    profile = ["", "none", "off", "disabled", "false"].includes(selected) ? "none" : ["joel", "arav"].includes(selected) ? selected : "josh";
  } catch {}
  document.documentElement.dataset.lifeosProfile = profile;
  try {
    // The same places as createProfileStorage (lib/storage/profile-storage.ts): a linked device keeps its own copy.
    const link = localStorage.getItem(${JSON.stringify(deviceLinkKey("*"))}.replace("*", profile));
    const linked = link && ${WORKSPACE_ID_PATTERN}.test(link) ? link : null;
    const scope = ${JSON.stringify(PROFILE_STORAGE_PREFIX)} + profile + (linked ? ".linked." + linked : ".v1") + ":";
    const legacy = profile === "josh" && !linked;
    const value = localStorage.getItem(scope + "lifeos.appearance.v1") ?? (legacy ? localStorage.getItem("lifeos.appearance.v1") : null);
    const appearance = value === "light" || value === "dark" || value === "system" || value === "sunset" ? value : "sunset";
    const resolved = appearance === "sunset" ? dallasSolarTheme(new Date())
      : appearance === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : appearance;
    const root = document.documentElement;
    root.dataset.lifeosAppearance = appearance;
    root.dataset.lifeosTheme = resolved;
    root.style.colorScheme = resolved;
    // Made here and not by React, which would add its own beside one that was already changed.
    const meta = document.head.appendChild(document.createElement("meta"));
    meta.name = "theme-color";
    meta.content = resolved === "dark" ? "#0b0b0d" : "#f2f3f6";
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(scope + "lifeos.preferences") ?? (legacy ? localStorage.getItem("lifeos.preferences") : null) ?? "{}") || {}; } catch {}
    // The same reading of older copies as withLook (lib/preferences/preferences.ts).
    if (!saved.lettering && saved.accent === "tab") saved.accent = undefined;
    for (const [name, key, usual] of ${JSON.stringify(LOOK_ATTRIBUTES)}) {
      root.dataset[name] = typeof saved[key] === "string" ? saved[key] : usual;
    }
  } catch {}
})();`;

/** Whether this is the installed app, a phone browser or a computer. */
const MODE_INIT = `(() => {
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
  try {
    const root = document.documentElement;
    const used = Object.keys(localStorage).some((key) => key.startsWith("lifeos."));
    if (standalone) {
      // Opening the app writes workspace keys before the person answers. Those keys alone
      // must not count as an answer if the phone closes Pod during the opening.
      const pending = "pod.profile-pending.v1";
      if (!used) localStorage.setItem(pending, "1");
      if (localStorage.getItem("lifeos.personal-profile.v1") !== null) localStorage.removeItem(pending);
      root.toggleAttribute("data-lifeos-new", localStorage.getItem(pending) === "1");
      // The icon it was added with (lib/brand/manifest.ts); the opening wears the same color.
      const asked = new URLSearchParams(location.search).get("icon");
      if (/^(?:${ICON_COLOR_IDS.join("|")})-(?:${ICON_STYLE_IDS.join("|")})$/.test(asked ?? "")) localStorage.setItem(${JSON.stringify(ICON_KEY)}, asked);
      const icon = (localStorage.getItem(${JSON.stringify(ICON_KEY)}) ?? "").split("-")[0];
      if (icon) root.dataset.lifeosIcon = icon;
      // Known before the first paint, so a reload never shows the opening's word again (mobile-pwa-launch-screen.tsx).
      let opened = null;
      try { opened = sessionStorage.getItem(${JSON.stringify(OPENED_KEY)}); } catch {}
      root.dataset.lifeosLaunch = opened ? "again" : "first";
    } else if (location.pathname === "/") {
      const bare = !location.search && !location.hash && localStorage.getItem(${JSON.stringify(FRONT_DOOR_KEY)}) === null;
      // A phone's browser shows the website first; so does a computer that has never opened the app.
      if (bare && (root.dataset.lifeosMobileBrowser === "true" || !used)) location.replace("/get");
      // The app saves workspace keys from here on, so record that this browser started as nobody's.
      else if (!used && root.dataset.lifeosProfile === "none" && localStorage.getItem("lifeos.personal-profile.v1") === null && localStorage.getItem("pod.profile-pending.v1") !== "1") localStorage.setItem("lifeos.personal-profile.v1", "none");
    }
  } catch {}
})();`;

export const metadata: Metadata = {
  title: { default: "Pod", template: "%s | Pod" },
  formatDetection: { telephone: false },
  ...installMetadata(DEFAULT_ICON),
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
        {/* Plain, so it runs before anything is painted. next/script waits for the app's own code, and until
            then the app would show in the wrong theme and without its opening. */}
        <script id="lifeos-init" dangerouslySetInnerHTML={{ __html: `${APPEARANCE_INIT}\n${MODE_INIT}` }} />
      </head>
      <body>
        <NativeMotion />
        <NativeAppChrome />
        {children}
      </body>
    </html>
  );
}
