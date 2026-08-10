import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import "./globals.css";
import "./native-mobile.css";
import "./neural-voice.css";
import "./ios26-glass.css";
import "./ios26-interactions.css";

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
        {children}
      </body>
    </html>
  );
}
