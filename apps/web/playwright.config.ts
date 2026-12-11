import { defineConfig, devices } from "@playwright/test";

/**
 * iPhone end-to-end tests against the real OpenNext Worker and local Durable Objects.
 * WebKit is the closest engine to iOS Safari that runs in CI. It still does not prove
 * installed-PWA (standalone) behavior, safe areas or the real software keyboard.
 *
 * `npm run test:e2e` builds the Worker, starts it with empty local state and runs the suite.
 */
const port = Number(process.env.E2E_PORT ?? 8788);
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  // To Do, My Calendar and device linking have no route in the shared four-tab app.
  // Josh's To Do list is one shared Durable Object, so specs run one at a time.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // device-link edits events in the removed My Calendar screen; rewrite it around To Do before re-enabling.
  testIgnore: ["**/device-link.e2e.ts"],
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    timezoneId: "America/Chicago",
    locale: "en-US",
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "iphone-webkit", use: { ...devices["iPhone 15"] } },
  ],
  webServer: {
    command: "node e2e/start-worker.mjs",
    url: baseURL,
    timeout: 600_000,
    reuseExistingServer: !process.env.CI,
    stdout: "ignore",
    stderr: "pipe",
  },
});
