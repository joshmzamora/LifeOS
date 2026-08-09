import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

initOpenNextCloudflareForDev();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@lifeos/core", "@lifeos/import", "@lifeos/scheduler"],
};

export default nextConfig;
