#!/usr/bin/env node
/**
 * On-demand smoke check for live UTD campus feeds (UREC, Library, Parking, Dining, Events).
 * Never runs in tests or CI. Usage: npm run check:feeds
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const esbuild = require(path.join(root, "node_modules/esbuild"));

async function loadTsModule(relPath) {
  const fullPath = path.join(root, relPath);
  const result = await esbuild.build({
    entryPoints: [fullPath],
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
  });
  const code = result.outputFiles[0].text;
  const url = `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
  return import(url);
}

async function fetchText(url, timeoutMs = 12_000) {
  const response = await fetch(url, {
    headers: {
      accept: "text/html,application/json",
      "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} ${response.statusText}`);
    error.status = response.status;
    throw error;
  }
  return response.text();
}

async function runCheck(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    console.log(`PASS  ${name.padEnd(18)} (${Date.now() - started}ms)  ${detail}`);
    return "pass";
  } catch (error) {
    const status = error && typeof error === "object" ? error.status : undefined;
    const label = name === "Dining menu API" && status === 403 ? "WARN" : "FAIL";
    console.error(`${label}  ${name.padEnd(18)} (${Date.now() - started}ms)  ${error instanceof Error ? error.message : String(error)}`);
    return label === "WARN" ? "warn" : "fail";
  }
}

async function main() {
  const campus = await loadTsModule("apps/web/src/lib/integrations/utd/campus-status.ts");
  const now = new Date();
  const dallasDay = now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

  const results = await Promise.all([
    runCheck("UREC hours", async () => {
      const html = await fetchText("https://urec.utdallas.edu/");
      const statuses = campus.parseUtdRecreationStatuses(html, now);
      if (!statuses.length) throw new Error("Parser returned 0 facilities");
      return statuses.map((s) => `${s.name}: ${s.hoursToday ?? "unknown"} (${s.open ? "open" : "closed"})`).join(" | ");
    }),
    runCheck("Library hours", async () => {
      const html = await fetchText("https://library.utdallas.edu/about-the-library/contacts-hours-location/");
      const status = campus.parseUtdLibraryStatus(html, now);
      if (!status.hoursToday) throw new Error("Parser returned no hoursToday");
      return `${status.name}: ${status.hoursToday} (${status.open ? "open" : "closed"})`;
    }),
    runCheck("Parking garages", async () => {
      const html = await fetchText("https://services.utdallas.edu/transit/garages/_code.php");
      const garages = campus.parseUtdParkingGarages(html);
      if (!garages.length) throw new Error("Parser returned 0 garages");
      return garages.map((g) => `${g.id}: ${g.available} open`).join(" | ");
    }),
    runCheck("Dining menu API", async () => {
      const url = `https://api.dineoncampus.com/v1/location/587113b83191a200db4e6995/periods?platform=0&date=${dallasDay}`;
      const text = await fetchText(url);
      const data = JSON.parse(text);
      const count = Array.isArray(data.periods) ? data.periods.length : 0;
      return `${dallasDay}: ${count} meal period(s)`;
    }),
    runCheck("UTD Localist API", async () => {
      const text = await fetchText("https://calendar.utdallas.edu/api/2/events?days=7&pp=25");
      const data = JSON.parse(text);
      const count = Array.isArray(data.events) ? data.events.length : 0;
      if (!count) throw new Error("Returned 0 events for next 7 days");
      return `${count} upcoming event(s)`;
    }),
  ]);

  const passed = results.filter((state) => state === "pass").length;
  const warned = results.filter((state) => state === "warn").length;
  const failed = results.filter((state) => state === "fail").length;
  console.log(`\n${passed}/${results.length} passed, ${warned} warned, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
