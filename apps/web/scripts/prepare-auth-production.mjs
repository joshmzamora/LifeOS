import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const cwd = process.cwd();
const wranglerPath = resolve(cwd, "wrangler.jsonc");
const statusPath = resolve(cwd, ".auth-production-status.json");

function run(command, args, { allowFailure = false, quiet = false } = {}) {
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

function parseJsonOutput(text) {
  const trimmed = text.trim();
  const firstArray = trimmed.indexOf("[");
  const firstObject = trimmed.indexOf("{");
  const start = [firstArray, firstObject].filter((value) => value >= 0).sort((a, b) => a - b)[0];
  if (start === undefined) throw new Error("Expected JSON output from Wrangler");
  return JSON.parse(trimmed.slice(start));
}

function readConfig() {
  return JSON.parse(readFileSync(wranglerPath, "utf8"));
}

function writeConfig(config) {
  writeFileSync(wranglerPath, `${JSON.stringify(config, null, 2)}\n`);
}

function hasCloudflareAuth() {
  const result = run("wrangler", ["auth", "token", "--json"], { allowFailure: true, quiet: true });
  return result.status === 0;
}

function listDatabases() {
  const result = run("wrangler", ["d1", "list", "--json"], { quiet: true });
  return parseJsonOutput(result.stdout);
}

function findDatabase(rows) {
  return rows.find((row) => row.name === "lifeos-auth");
}

function databaseId(row) {
  return row?.uuid ?? row?.id ?? row?.database_id ?? "";
}

function listSecrets() {
  const result = run("wrangler", ["secret", "list", "--format", "json"], {
    allowFailure: true,
    quiet: true,
  });
  if (result.status !== 0) return [];
  const parsed = parseJsonOutput(result.stdout);
  return Array.isArray(parsed) ? parsed.map((entry) => entry.name ?? entry.key).filter(Boolean) : [];
}

if (!hasCloudflareAuth()) {
  console.log("Cloudflare credentials are not available in this build context; skipping remote auth provisioning.");
  process.exit(0);
}

let databases = listDatabases();
let database = findDatabase(databases);

if (!database) {
  console.log("Provisioning production D1 database lifeos-auth.");
  run("wrangler", ["d1", "create", "lifeos-auth"]);
  databases = listDatabases();
  database = findDatabase(databases);
}

const id = databaseId(database);
if (!id) throw new Error("Cloudflare did not return an ID for lifeos-auth");

const config = readConfig();
const binding = config.d1_databases?.find((item) => item.binding === "AUTH_DB");
if (!binding) throw new Error("AUTH_DB binding is missing from wrangler.jsonc");
binding.database_name = "lifeos-auth";
binding.database_id = id;
writeConfig(config);

console.log("Applying production Better Auth D1 migrations.");
run("wrangler", ["d1", "migrations", "apply", "lifeos-auth", "--remote"]);

const schemaResult = run(
  "wrangler",
  [
    "d1",
    "execute",
    "lifeos-auth",
    "--remote",
    "--command",
    "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
    "--json",
  ],
  { quiet: true },
);
const schemaText = JSON.stringify(parseJsonOutput(schemaResult.stdout));
for (const table of ["user", "session", "account", "verification", "d1_migrations", "ai_provider_budget_reservations"]) {
  if (!schemaText.includes(`\"${table}\"`)) {
    throw new Error(`Production auth schema is missing ${table}`);
  }
}

const remoteSecrets = listSecrets();
writeFileSync(
  statusPath,
  `${JSON.stringify(
    {
      databaseId: id,
      remoteSecrets,
      preparedAt: new Date().toISOString(),
    },
    null,
    2,
  )}\n`,
);

console.log(`Production auth database is ready (${id}).`);
console.log(
  `Remote auth secret names present: ${remoteSecrets.length ? remoteSecrets.join(", ") : "none"}`,
);
