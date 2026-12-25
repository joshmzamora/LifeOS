// Starts the real OpenNext Worker with local Durable Objects for Playwright.
// Every run begins with empty Wrangler state so tests never see a previous run's data,
// and nothing here can reach production storage.
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = process.env.E2E_PORT ?? "8788";
// Two suites using different ports must never reset each other's local databases.
if (!/^\d{1,5}$/.test(port)) throw new Error("Expected a numeric E2E_PORT");
const stateDir = join(webRoot, ".wrangler", "e2e-state-" + port);
const npx = process.platform === "win32" ? "npx.cmd" : "npx";

function run(args) {
  return spawn(npx, args, { cwd: webRoot, stdio: "inherit", shell: process.platform === "win32" });
}

function waitFor(child) {
  return new Promise((resolve, reject) => {
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${child.spawnargs.join(" ")} exited with ${code}`))));
  });
}

// CI builds the Worker in an earlier step and sets E2E_SKIP_BUILD=1 to reuse it.
// Locally, always rebuild so the tests never run against stale output.
if (process.env.E2E_SKIP_BUILD !== "1" || !existsSync(join(webRoot, ".open-next", "worker.js"))) {
  await waitFor(run(["opennextjs-cloudflare", "build"]));
  await waitFor(spawn(process.execPath, ["scripts/offline-assets.mjs"], { cwd: webRoot, stdio: "inherit" }));
}

rmSync(stateDir, { recursive: true, force: true });

const wranglerArgs = [
  "wrangler", "dev",
  "--config", "wrangler.jsonc",
  "--ip", "127.0.0.1",
  "--port", port,
  "--persist-to", stateDir,
  // profile-lock.e2e.ts: a lock starts after seconds instead of days. Counts only on this computer.
  "--var", "POD_LOCK_WAIT_MS:15000", "POD_LOCK_HISTORY_MS:0",
  "--show-interactive-dev-session=false",
];

// workerd occasionally dies with "disconnected: ... Broken pipe" when the browser
// drops an in-flight response (seen in CI right after the Dining failure tests),
// which used to fail every later test. Restart it on the same persisted state so
// one upstream crash costs a retry, not the run. Ctrl-C/SIGTERM still stop it.
const MAX_RESTARTS = 3;
let restarts = 0;
let stopping = false;
let worker = start();

function start() {
  const child = run(wranglerArgs);
  child.on("exit", (code, signal) => {
    if (stopping) process.exit(code ?? 0);
    if (restarts >= MAX_RESTARTS) {
      console.error(`[e2e] wrangler dev exited (${signal ?? code}) after ${restarts} restarts; giving up.`);
      process.exit(code ?? 1);
    }
    restarts += 1;
    console.error(`[e2e] wrangler dev exited (${signal ?? code}); restarting (${restarts}/${MAX_RESTARTS}).`);
    worker = start();
  });
  return child;
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopping = true;
    worker.kill(signal);
  });
}
