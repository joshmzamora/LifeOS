// Starts the real OpenNext Worker with local Durable Objects for Playwright.
// Every run begins with empty Wrangler state so tests never see a previous run's data,
// and nothing here can reach production storage.
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const stateDir = join(webRoot, ".wrangler", "e2e-state");
const port = process.env.E2E_PORT ?? "8788";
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
}

rmSync(stateDir, { recursive: true, force: true });

const worker = run([
  "wrangler", "dev",
  "--config", "wrangler.jsonc",
  "--ip", "127.0.0.1",
  "--port", port,
  "--persist-to", stateDir,
  "--show-interactive-dev-session=false",
]);

for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => worker.kill(signal));
worker.on("exit", (code) => process.exit(code ?? 0));
