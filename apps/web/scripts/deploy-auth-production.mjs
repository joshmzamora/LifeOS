import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const cwd = process.cwd();
const wranglerPath = resolve(cwd, "wrangler.jsonc");
const statusPath = resolve(cwd, ".auth-production-status.json");

function run(command, args, { quiet = false, allowFailure = false } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: process.env,
  });
  if (!quiet) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  }
  if (result.status !== 0 && !allowFailure) {
    throw new Error(`${command} ${args.join(" ")} failed with ${result.status}`);
  }
  return result;
}

function readConfig() {
  return JSON.parse(readFileSync(wranglerPath, "utf8"));
}

function writeConfig(config) {
  writeFileSync(wranglerPath, `${JSON.stringify(config, null, 2)}\n`);
}

function canonicalWorkerUrl(output) {
  const canonical = output.match(/https:\/\/lifeos\.[a-z0-9-]+\.workers\.dev/gi);
  if (canonical?.length) return canonical.at(-1);
  const anyWorkerUrl = output.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/gi);
  return anyWorkerUrl?.at(-1) ?? null;
}

async function getStatus(url, init) {
  try {
    const response = await fetch(url, { redirect: "manual", ...init });
    return response.status;
  } catch (error) {
    console.error(`Smoke request failed for ${url}:`, error);
    return 0;
  }
}

function githubAuthorization() {
  if (process.env.GITHUB_TOKEN) return `Bearer ${process.env.GITHUB_TOKEN}`;
  if (process.env.GH_TOKEN) return `Bearer ${process.env.GH_TOKEN}`;

  const result = run(
    "git",
    ["config", "--get", "http.https://github.com/.extraheader"],
    { quiet: true, allowFailure: true },
  );
  if (result.status !== 0 || !result.stdout) return null;
  const match = result.stdout.trim().match(/^AUTHORIZATION:\s*(.+)$/i);
  return match?.[1] ?? null;
}

async function reportReadiness(body) {
  const authorization = githubAuthorization();
  if (!authorization) {
    console.log("No writable GitHub credential is exposed to the Cloudflare build; readiness remains in build logs.");
    return;
  }

  try {
    const response = await fetch(
      "https://api.github.com/repos/joshmzamora/LifeOS/issues/2/comments",
      {
        method: "POST",
        headers: {
          accept: "application/vnd.github+json",
          authorization,
          "content-type": "application/json",
          "user-agent": "lifeos-cloudflare-build",
          "x-github-api-version": "2022-11-28",
        },
        body: JSON.stringify({ body }),
      },
    );
    if (!response.ok) {
      console.log(`Cloudflare build GitHub readiness report was not permitted (HTTP ${response.status}).`);
      return;
    }
    console.log("Published non-sensitive production auth readiness metadata to PR #2.");
  } catch (error) {
    console.log(`Could not publish readiness metadata to GitHub: ${String(error)}`);
  }
}

if (!existsSync(statusPath)) {
  run(process.execPath, [resolve(cwd, "scripts/prepare-auth-production.mjs")]);
}
if (!existsSync(statusPath)) {
  throw new Error("Production auth provisioning did not produce a Cloudflare status file");
}

const prepared = JSON.parse(readFileSync(statusPath, "utf8"));
let config = readConfig();

console.log("Deploying LifeOS with the provisioned production auth database.");
let deploy = run("opennextjs-cloudflare", ["deploy"], { quiet: true });
let deployOutput = `${deploy.stdout ?? ""}\n${deploy.stderr ?? ""}`;
process.stdout.write(deployOutput);

const workerUrl = canonicalWorkerUrl(deployOutput);
if (!workerUrl) throw new Error("Could not determine the deployed workers.dev URL");

if (config.vars?.BETTER_AUTH_URL !== workerUrl) {
  config = readConfig();
  config.vars = { ...(config.vars ?? {}), BETTER_AUTH_URL: workerUrl };
  writeConfig(config);
  console.log(`Configured BETTER_AUTH_URL=${workerUrl}; redeploying production configuration.`);
  deploy = run("opennextjs-cloudflare", ["deploy"], { quiet: true });
  deployOutput = `${deploy.stdout ?? ""}\n${deploy.stderr ?? ""}`;
  process.stdout.write(deployOutput);
}

config = readConfig();
const secretNames = new Set(prepared.remoteSecrets ?? []);
const missing = [];
if (!secretNames.has("BETTER_AUTH_SECRET")) missing.push("BETTER_AUTH_SECRET");
if (!config.vars?.GOOGLE_CLIENT_ID) missing.push("GOOGLE_CLIENT_ID");
if (!secretNames.has("GOOGLE_CLIENT_SECRET")) missing.push("GOOGLE_CLIENT_SECRET");

const authStatus = await getStatus(`${workerUrl}/api/auth/get-session`);
const dataStatus = await getStatus(`${workerUrl}/api/data`);
console.log(`Smoke: /api/auth/get-session -> HTTP ${authStatus}`);
console.log(`Smoke: unauthenticated /api/data -> HTTP ${dataStatus}`);

if (authStatus === 0 || authStatus === 404) {
  throw new Error("Better Auth route is not reachable in the deployed Worker");
}
if (dataStatus === 0 || dataStatus === 404) {
  throw new Error("LifeOS data route is not reachable in the deployed Worker");
}

if (!missing.includes("BETTER_AUTH_SECRET")) {
  if (authStatus !== 200) {
    throw new Error(`Expected configured Better Auth session route to return 200, got ${authStatus}`);
  }
  if (dataStatus !== 401) {
    throw new Error(`Expected unauthenticated /api/data to return 401, got ${dataStatus}`);
  }
}

let providerStatus = null;
if (missing.length) {
  console.log(`Production auth configuration still missing: ${missing.join(", ")}`);
  console.log("Authenticated /api/data smoke coverage is blocked until those values are configured.");
} else {
  providerStatus = await getStatus(`${workerUrl}/api/auth/sign-in/social`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider: "google", callbackURL: "/" }),
  });
  if (providerStatus === 0 || providerStatus >= 500) {
    throw new Error(`Google OAuth route smoke failed with HTTP ${providerStatus}`);
  }
  console.log(`Smoke: Google OAuth sign-in route -> HTTP ${providerStatus}`);
  console.log("A real Google OAuth browser session is required for the final authenticated /api/data request.");
}

const callbackUrl = `${workerUrl}/api/auth/callback/google`;
console.log(`Production auth D1: lifeos-auth (${prepared.databaseId})`);
console.log(`Production callback URL: ${callbackUrl}`);

const readiness = [
  "### LifeOS production auth readiness",
  "",
  `- D1: \`lifeos-auth\` (\`${prepared.databaseId}\`)`,
  `- Worker: \`${workerUrl}\``,
  `- Google callback: \`${callbackUrl}\``,
  `- Auth route smoke: HTTP ${authStatus}`,
  `- Unauthenticated \`/api/data\` smoke: HTTP ${dataStatus}`,
  `- Missing configuration: ${missing.length ? missing.map((name) => `\`${name}\``).join(", ") : "none"}`,
  providerStatus === null ? "- Authenticated `/api/data` smoke: blocked by missing auth configuration" : `- Google sign-in route smoke: HTTP ${providerStatus}; authenticated data smoke still requires a real Google browser session`,
].join("\n");
await reportReadiness(readiness);
