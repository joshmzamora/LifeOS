#!/usr/bin/env node
/**
 * LifeOS agent coordination snapshot. Reads local Git and GitHub only.
 * Does not synchronize chats, touch production, publish credentials or alter PRs.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const REPOSITORY = "joshmzamora/LifeOS";
const API = `https://api.github.com/repos/${REPOSITORY}`;
const MAX_PR_PAGES = 30; // GitHub lists a maximum of 3,000 files per PR.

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

/** Broad source ownership is a *review hint*, not proof of a merge conflict. */
export function sourceOwner(path) {
  if (/^apps\/web\/src\/app\/styles\/[^/]+\.css$/.test(path)) return "shared-css";
  if (/^apps\/web\/src\/(?:components\/gym-|lib\/gym\/)/.test(path)) return "gym";
  if (/^apps\/web\/src\/(?:components\/(?:simple-todo|todo-)|lib\/todos\/|lib\/hooks\/use-shared-todos)/.test(path)) return "todo";
  if (/^apps\/web\/src\/(?:components\/(?:navigation|lifeos-navigation|lifeos-app)|lib\/hooks\/use-app-navigation)/.test(path)) return "navigation";
  if (/^apps\/web\/src\/(?:components\/utd-|lib\/integrations\/utd\/)/.test(path)) return "utd";
  if (/^apps\/web\/src\/components\/(?:week-|upcoming-|mobile-calendar)/.test(path)) return "calendar";
  return null;
}

export function classifyOverlap(paths, changed) {
  const edited = new Set(changed);
  const exact = paths.filter(path => edited.has(path));
  const touchedOwners = new Set(changed.map(sourceOwner).filter(Boolean));
  const related = paths.filter(path => !edited.has(path) && sourceOwner(path) && touchedOwners.has(sourceOwner(path)));
  return { exact: [...new Set(exact)], related: [...new Set(related)] };
}

export function parseArgs(argv) {
  const options = { json: false, paths: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json") { options.json = true; continue; }
    if (argv[i] === "--paths" || argv[i] === "--path") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--paths requires a repository-relative path or comma-separated paths");
      options.paths.push(...value.split(",").map(s => s.trim()).filter(Boolean));
      continue;
    }
    throw new Error(`Unknown argument: ${argv[i]}. Use --json or --paths path[,path]`);
  }
  options.paths = [...new Set(options.paths.map(p => p.replace(/^\.\//, "")))];
  if (options.paths.some(p => p.startsWith("/") || p.split("/").includes(".."))) {
    throw new Error("--paths must contain repository-relative paths");
  }
  return options;
}

export function formatReport(snapshot) {
  const remote = snapshot.remote;
  const prs = remote.pullRequests === null
    ? "unavailable"
    : remote.pullRequests.length === 0
      ? "none"
      : remote.pullRequests.map(pr => `#${pr.number} ${pr.draft ? "(draft) " : ""}${pr.title} [${pr.branch} @ ${pr.headSha?.slice(0, 9) ?? "?"}]`).join("; ");
  const lines = [
    `LifeOS agent snapshot: ${snapshot.asOf}`,
    `Local: ${snapshot.local.branch ?? "unknown"} @ ${snapshot.local.sha ?? "unknown"}; working tree ${snapshot.local.dirty === null ? "unknown" : snapshot.local.dirty ? "modified" : "clean"}`,
    `GitHub main (captured): ${remote.mainSha ?? "unavailable"}`,
    `Open PRs: ${prs}`,
    `Main CI validate: ${remote.checks.ci}`,
    `Main Cloudflare Workers Builds: ${remote.checks.cloudflare}`,
    "Live device/app revision: unverified (check production and PWA separately)",
  ];
  if (snapshot.paths.length) {
    lines.push(`Requested source scope: ${snapshot.paths.join(", ")}`);
    if (remote.overlaps === null) lines.push("PR overlap check: unavailable; do not assume there is no conflict.");
    else if (remote.overlaps.length === 0) lines.push("PR overlap check: no overlaps found in inspected open PRs (not a guarantee of merge safety).");
    else for (const pr of remote.overlaps) {
      const flags = [
        pr.exact.length && `same files: ${pr.exact.join(", ")}`,
        pr.related.length && `shared owner review: ${pr.related.join(", ")}`,
        pr.incomplete && "PR file list incomplete",
      ].filter(Boolean);
      lines.push(`PR overlap #${pr.number} [${pr.branch}]: ${flags.join("; ") || "scope unknown"}`);
    }
  }
  if (remote.mainChangedDuringRead) lines.push("STALE SNAPSHOT: GitHub main moved during inspection; fetch latest status before editing.");
  if (remote.error) lines.push(`Remote lookup: ${remote.error}`);
  lines.push("Before editing: review PR diffs and owners. Before reporting success: check the submitted SHA, CI and Cloudflare separately.");
  return lines.join("\n");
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

async function pullRequestFiles(number, request) {
  const files = [];
  for (let page = 1; page <= MAX_PR_PAGES; page++) {
    const result = await request(`/pulls/${number}/files?per_page=100&page=${page}`);
    if (!Array.isArray(result)) throw new Error(`Invalid files response for PR #${number}`);
    files.push(...result.map(file => file.filename));
    if (result.length < 100) return { files, complete: true };
  }
  return { files, complete: false };
}

/**
 * Optional request injection keeps all network edge cases unit-testable.
 * Main checks are pinned to initial main SHA, never mixed with another commit.
 */
export async function getSnapshot({
  token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "",
  paths = [],
  request = (path) => githubFetch(path, token),
  local = null,
  now = new Date().toISOString(),
} = {}) {
  const scope = [...new Set(paths.map(p => p.replace(/^\.\//, "")))];
  const snapshot = {
    asOf: now,
    paths: scope,
    local: local ?? { branch: git("branch", "--show-current"), sha: git("rev-parse", "HEAD"), dirty: null },
    remote: {
      repository: REPOSITORY,
      mainSha: null,
      mainChangedDuringRead: false,
      pullRequests: null,
      checks: { ci: "unavailable", cloudflare: "unavailable" },
      overlaps: null,
      error: null,
    },
  };
  if (local === null) {
    const dirty = git("status", "--porcelain");
    if (dirty !== null) snapshot.local.dirty = dirty.length > 0;
  }
  if (!token) {
    snapshot.remote.error = "Private GitHub status unavailable without GH_TOKEN/GITHUB_TOKEN; ChatGPT can use its connected GitHub tool instead.";
    return snapshot;
  }
  const warnings = [];
  try {
    const head = await request("/commits/main");
    snapshot.remote.mainSha = head.sha;
    const [prs, checkRuns] = await Promise.all([
      request("/pulls?state=open&per_page=100"),
      request(`/commits/${head.sha}/check-runs?per_page=100`),
    ]);
    if (!Array.isArray(prs)) throw new Error("Unexpected open PR response");
    snapshot.remote.pullRequests = prs.map(pr => ({
      number: pr.number,
      title: pr.title,
      draft: pr.draft,
      branch: pr.head.ref,
      headSha: pr.head.sha,
      url: pr.html_url,
    }));
    snapshot.remote.checks = summarizeChecks(checkRuns.check_runs);
    if (prs.length >= 100) warnings.push("Open PR list may be incomplete (100 entries); check GitHub pagination.");

    if (scope.length) {
      snapshot.remote.overlaps = [];
      for (const pr of prs) {
        if (pr.head.ref === snapshot.local.branch && pr.head.repo?.full_name === REPOSITORY) continue; // Our own PR.
        try {
          const { files, complete } = await pullRequestFiles(pr.number, request);
          const match = classifyOverlap(scope, files);
          if (match.exact.length || match.related.length || !complete) {
            snapshot.remote.overlaps.push({
              number: pr.number, branch: pr.head.ref,
              ...match, incomplete: !complete,
            });
          }
          if (!complete) warnings.push(`PR #${pr.number} lists 3,000 files; inspect its entire diff manually.`);
        } catch (error) {
          snapshot.remote.overlaps.push({ number: pr.number, branch: pr.head.ref, exact: [], related: [], incomplete: true });
          warnings.push(`PR #${pr.number} file inspection failed: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    try {
      const current = await request("/commits/main");
      snapshot.remote.mainChangedDuringRead = current.sha !== head.sha;
      if (snapshot.remote.mainChangedDuringRead) warnings.push("main changed during inspection; re-run status before editing.");
    } catch (error) {
      warnings.push(`Could not verify main is unchanged: ${error instanceof Error ? error.message : String(error)}`);
    }
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
  }
  snapshot.remote.error = warnings.length ? warnings.join(" | ") : null;
  return snapshot;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const snapshot = await getSnapshot({ paths: args.paths });
  process.stdout.write(args.json ? JSON.stringify(snapshot, null, 2) + "\n" : formatReport(snapshot) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`Could not inspect LifeOS: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
