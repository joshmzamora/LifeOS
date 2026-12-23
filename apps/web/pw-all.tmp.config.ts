import base from "./playwright.config";
import { devices } from "@playwright/test";
export default { ...base, webServer: { ...(base.webServer as object), command: "node e2e-tmp/start-worker.mjs", url: `http://127.0.0.1:${process.env.E2E_PORT}` }, testDir: "./e2e-tmp", projects: [{ name: "iphone-chromium", use: { ...devices["iPhone 15"], defaultBrowserType: "chromium" as const, browserName: "chromium" as const, launchOptions: { executablePath: "/opt/pw-browsers/chromium" } } }] };
