import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

if (process.env.NODE_ENV === "development") {
  initOpenNextCloudflareForDev();
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // public/_headers covers static files only; Cloudflare doesn't apply it to pages and API answers.
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ],
  }, {
    // The website's demo is the whole app in a frame that may not talk to anything (lib/demo). The browser
    // enforces it: no origin of its own, no requests, no place but the website to be framed.
    source: "/get/demo",
    headers: [
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "X-Robots-Tag", value: "noindex" },
      { key: "Content-Security-Policy", value: "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox; connect-src 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'; frame-ancestors 'self'" },
    ],
  }],
  transpilePackages: ["@lifeos/core", "@lifeos/scheduler"],
};

export default nextConfig;
