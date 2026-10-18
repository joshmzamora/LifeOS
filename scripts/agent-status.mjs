#!/usr/bin/env node
/**
 * Read-only, point-in-time LifeOS agent status. Never writes credentials or a
 * supposedly current status file. Remote inspection requires an API token.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const REPOSITORY = "joshmzamora/LifeOS";
const API = `https://api.github.com/repos/${REPOSITORY}`;

function git(...args) {
  try { return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return null; }
}

export function checkResult(runs, name) {
  if (!Array.isArray(runs)) return "unavailable";
  const found = runs.find(run => run.name === name);
  if (!found) return "missing";
  return found.status === "completed" ? (found.conclusion ?? "unknown") : "pending";
}

export function summarizeChecks(runs) {
  return {
    ci: checkResult(runs, "validate"),
    cloudflare: checkResult(runs, "Workers Builds: lifeos"),
  };
}

export function formatReport(snapshot) {
  const remote = snapshot.remote;
  const prs = remote.pullRequests === null
    ? "unavailable"
    : remote.pullRequests.length === 0
      ? "none"
      : remote.pullRequests.map(pr => `#${pr.number} ${pr.draft ? "(draft) " : ""}${pr.title} [${pr.branch}]`).join("; ");
  return [
    `LifeOS agent snapshot: ${snapshot.asOf}`,
    `Local: ${snapshot.local.branch ?? "unknown"} @ ${snapshot.local.sha ?? "unknown"}; working tree ${snapshot.local.dirty === null ? "unknown" : snapshot.local.dirty ? "modified" : "clean"}`,
    `GitHub main: ${remote.mainSha ?? "unavailable"}`,
    `Open PRs: ${prs}`,
    `CI validate: ${remote.checks.ci}`,
    `Cloudflare Workers Builds: ${remote.checks.cloudflare}`,
    "Live device/app revision: unverified (inspect production and PWA separately)",
    ...(remote.error ? [`Remote lookup: ${remote.error}`] : []),
    "Before editing: inspect open PR diffs for overlap; before claiming success: recheck checks on your exact commit.",
  ].join("\n");
}

async function githubFetch(path, token) {
  const response = await fetch(`${API}${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for ${path.split("?")[0]}`);
  return response.json();
}

export async function getSnapshot({ token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "" } = {}) {
  const snapshot = {
    asOf: new Date().toISOString(),
    local: {
      branch: git("branch", "--show-current"),
      sha: git("rev-parse", "HEAD"),
      dirty: null,
    },
    remote: {
      repository: REPOSITORY,
      mainSha: null,
      pullRequests: null,
      checks: { ci: "unavailable", cloudflare: "unavailable" },
      error: null,
    },
  };
  const dirty = git("status", "--porcelain");
  if (dirty !== null) snapshot.local.dirty = dirty.length > 0;

  if (!token) {
    snapshot.remote.error = "GitHub private-repo status not fetched; set GH_TOKEN or GITHUB_TOKEN with read access, or use the ChatGPT GitHub connector.";
    return snapshot;
  }

  try {
    const head = await githubFetch("/commits/main", token);
    snapshot.remote.mainSha = head.sha;
    // Both queries describe the same captured main SHA even if main moves later.
    const [prs, checkRuns] = await Promise.all([
      githubFetch("/pulls?state=open&per_page=100", token),
      githubFetch(`/commits/${head.sha}/check-runs?per_page=100`, token),
    ]);
    snapshot.remote.pullRequests = prs.map(pr => ({
      number: pr.number,
      title: pr.title,
      draft: pr.draft,
      branch: pr.head.ref,
      url: pr.html_url,
    }));
    snapshot.remote.checks = summarizeChecks(checkRuns.check_runs);
    if (prs.length === 100) snapshot.remote.error = "Open PR list may have more than 100 entries; inspect GitHub pagination.";
  } catch (error) {
    snapshot.remote.error = error instanceof Error ? error.message : String(error);
  }
  return snapshot;
}

async function main() {
  const snapshot = await getSnapshot();
  process.stdout.write(process.argv.includes("--json")
    ? JSON.stringify(snapshot, null, 2) + "\n"
    : formatReport(snapshot) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`Could not inspect LifeOS: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
