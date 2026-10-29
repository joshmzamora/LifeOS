#!/usr/bin/env node
/**
 * LifeOS agent coordination snapshot. Reads local Git and GitHub only.
 * Does not synchronize chats, touch production, publish credentials or alter PRs.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { appendFileSync } from "node:fs";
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


const RELEASE_COOLDOWN_MS = 6 * 60 * 60 * 1000;

/**
 * Conservative, advisory release preflight. Never interpret a snapshot as
 * permission to skip a fresh main/open-PR check immediately before a write.
 */
export function releaseEligibility({
  mainCommittedAt = null,
  pullRequests = null,
  now = new Date().toISOString(),
  mainChangedDuringRead = false,
  prListComplete = true,
  mainVerified = true,
} = {}) {
  const commitMs = Date.parse(mainCommittedAt ?? "");
  const nowMs = Date.parse(now);
  const validTime = Number.isFinite(commitMs) && Number.isFinite(nowMs) && commitMs <= nowMs;
  const eligibleAt = validTime ? new Date(commitMs + RELEASE_COOLDOWN_MS).toISOString() : null;
  if (!mainVerified || mainChangedDuringRead || !Array.isArray(pullRequests) || !prListComplete) {
    return { allowed: false, status: "unknown", reason: "Main or open-PR snapshot is incomplete or stale", eligibleAt };
  }
  if (pullRequests.length > 0) {
    return { allowed: false, status: "blocked", reason: `${pullRequests.length} open PR(s)`, eligibleAt };
  }
  if (!validTime) {
    return { allowed: false, status: "unknown", reason: "Main commit time is unavailable or invalid", eligibleAt: null };
  }
  if (nowMs < commitMs + RELEASE_COOLDOWN_MS) {
    return { allowed: false, status: "blocked", reason: "Main committed within the past six hours", eligibleAt };
  }
  return { allowed: true, status: "clear", reason: "No open PRs and six-hour cooldown elapsed", eligibleAt };
}

/** Broad source ownership is a *review hint*, not proof of a merge conflict. */
export function sourceOwner(path) {
  if (/^apps\/web\/src\/app\/styles\/[^/]+\.css$/.test(path)) return "shared-css";
  if (/^apps\/web\/src\/(?:components\/gym-|lib\/gym\/)/.test(path)) return "gym";
  if (/^apps\/web\/src\/(?:components\/(?:simple-todo|todo-)|lib\/todos\/|lib\/hooks\/use-shared-todos)/.test(path)) return "todo";
  if (/^apps\/web\/src\/(?:components\/(?:navigation|lifeos-navigation|lifeos-app)|lib\/hooks\/use-app-navigation)/.test(path)) return "navigation";
  if (/^apps\/web\/src\/(?:components\/utd-|lib\/integrations\/utd\/)/.test(path)) return "utd";
  if (/^apps\/web\/src\/components\/(?:calendar-|week-|upcoming-|mobile-calendar)/.test(path) ||
      /^apps\/web\/src\/lib\/(?:dates\/|planning\/|integrations\/calendar-feed\/|hooks\/use-(?:calendar-|lifeos-calendar))/.test(path)) return "calendar";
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
  const options = { json: false, paths: [], pr: null, summary: false, releaseGate: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json") { options.json = true; continue; }
    if (argv[i] === "--summary") { options.summary = true; continue; }
    if (argv[i] === "--release-gate") { options.releaseGate = true; continue; }
    if (argv[i] === "--pr") {
      const value = argv[++i];
      if (!value || !/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value))) {
        throw new Error("--pr requires a positive integer pull-request number");
      }
      options.pr = Number(value);
      continue;
    }
    if (argv[i] === "--paths" || argv[i] === "--path") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--paths requires a repository-relative path or comma-separated paths");
      options.paths.push(...value.split(",").map(s => s.trim()).filter(Boolean));
      continue;
    }
    throw new Error(`Unknown argument: ${argv[i]}. Use --json, --paths path[,path], --pr number, --summary, or --release-gate`);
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
    ...(snapshot.pr === null ? [] : [`Target PR: #${snapshot.pr} @ ${remote.targetPr?.headSha ?? "unavailable"}`]),
    `Open PRs: ${prs}`,
    `Shared six-hour release gate: ${remote.release?.status ?? "unknown"} (${remote.release?.reason ?? "not evaluated"})${remote.release?.eligibleAt ? `; cooldown ends ${remote.release.eligibleAt}` : ""}`,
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
  if (remote.prListChangedDuringRead) lines.push("STALE SNAPSHOT: Open PRs changed during inspection; fetch the latest PR list.");
  if (remote.targetPrChangedDuringRead) lines.push("STALE SNAPSHOT: target PR head moved during inspection; recheck the current PR.");
  if (remote.error) lines.push(`Remote lookup: ${remote.error}`);
  lines.push("Before editing: review PR diffs and owners. Before reporting success: check the submitted SHA, CI and Cloudflare separately.");
  return lines.join("\n");
}

/**
 * Advisory GitHub Actions summary. Treat uninspected PR files as unknown, never
 * as a clean bill of health. No comments, labels, status writes or PR mutations.
 */
export function formatMarkdownSummary(snapshot) {
  const r = snapshot.remote;
  const rows = [
    "### LifeOS cross-agent overlap preflight",
    "",
    `- PR: ${snapshot.pr === null ? "not selected" : `#${snapshot.pr}`}${r.targetPr?.headSha ? ` (head \`${r.targetPr.headSha.slice(0, 12)}\`)` : " (head unavailable)"}`,
    `- Captured main SHA: \`${r.mainSha ?? "unavailable"}\``,
    `- Shared six-hour release gate: **${r.release?.status ?? "unknown"}** (${r.release?.reason ?? "not evaluated"})`,
    `- Changed files inspected: ${snapshot.paths.length}`,
    `- Main CI: **${r.checks.ci}**; main Cloudflare: **${r.checks.cloudflare}** (these are main checks, not the PR's checks)`,
    "",
  ];
  if (r.overlaps === null) {
    rows.push("⚠️ **Unknown:** the open-PR overlap inspection could not be completed.");
  } else if (r.overlaps.length === 0) {
    rows.push("No overlaps detected in the inspected open pull requests. This does not guarantee merge safety.");
  } else {
    rows.push("| Open PR | Same files | Related source-owner files | Inspection |");
    rows.push("| --- | ---: | ---: | --- |");
    for (const overlap of r.overlaps) {
      rows.push(`| #${overlap.number} | ${overlap.exact.length} | ${overlap.related.length} | ${overlap.incomplete ? "Incomplete; review manually" : "Reviewed"} |`);
      for (const path of overlap.exact.slice(0, 8)) rows.push(`  - #${overlap.number} exact file: \`${path.replaceAll("|", "_").replaceAll("`", "_").replaceAll("\r", "_").replaceAll("\n", "_")}\``);
      for (const path of overlap.related.slice(0, 8)) rows.push(`  - #${overlap.number} shared source owner: \`${path.replaceAll("|", "_").replaceAll("`", "_").replaceAll("\r", "_").replaceAll("\n", "_")}\``);
    }
  }
  if (r.mainChangedDuringRead || r.prListChangedDuringRead || r.targetPrChangedDuringRead) {
    rows.push("⚠️ **Stale snapshot:** main or this PR changed during inspection. Fetch the current state again.");
  }
  if (r.error) rows.push("⚠️ Some GitHub data was unavailable or incomplete; inspect the linked PRs manually.");
  rows.push("", "**Advisory only.** This does not block merging or prove the live PWA was updated. Review overlapping diffs before merging.");
  return rows.join("\n") + "\n";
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
  pr = null,
  request = (path) => githubFetch(path, token),
  local = null,
  now = new Date().toISOString(),
} = {}) {
  let scope = [...new Set(paths.map(p => p.replace(/^\.\//, "")))];
  const snapshot = {
    asOf: now,
    pr,
    paths: scope,
    local: local ?? { branch: git("branch", "--show-current"), sha: git("rev-parse", "HEAD"), dirty: null },
    remote: {
      repository: REPOSITORY,
      mainSha: null,
      mainCommittedAt: null,
      release: releaseEligibility(),
      mainChangedDuringRead: false,
      prListChangedDuringRead: false,
      targetPrChangedDuringRead: false,
      targetPr: null,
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
  let mainVerified = false;
  let prListVerified = false;
  try {
    const head = await request("/commits/main");
    snapshot.remote.mainSha = head.sha;
    snapshot.remote.mainCommittedAt = head.commit?.committer?.date ?? head.commit?.author?.date ?? null;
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

    if (pr !== null) {
      const target = prs.find(entry => entry.number === pr);
      if (!target) {
        warnings.push(`Target PR #${pr} is not among currently open PRs; source scope is unverified.`);
        scope = [];
      } else {
        try {
          const own = await pullRequestFiles(pr, request);
          scope = [...new Set([...scope, ...own.files])];
          snapshot.remote.targetPr = { number: pr, headSha: target.head.sha, complete: own.complete };
          if (!own.complete) warnings.push(`PR #${pr} changed files exceed the API's 3,000-file limit; overlap cannot be complete.`);
        } catch (error) {
          scope = [];
          warnings.push(`Could not inspect PR #${pr} files: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    snapshot.paths = scope;

    if (scope.length) {
      snapshot.remote.overlaps = [];
      for (const pr of prs) {
        if ((snapshot.pr !== null && pr.number === snapshot.pr) ||
            (snapshot.pr === null && pr.head.ref === snapshot.local.branch && pr.head.repo?.full_name === REPOSITORY)) continue; // Our own PR.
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
    if (pr !== null && snapshot.remote.targetPr !== null) {
      try {
        const currentPr = await request(`/pulls/${pr}`);
        snapshot.remote.targetPrChangedDuringRead = currentPr.head?.sha !== snapshot.remote.targetPr.headSha;
        if (snapshot.remote.targetPrChangedDuringRead) warnings.push(`PR #${pr} head changed during inspection; re-run preflight.`);
      } catch (error) {
        warnings.push(`Could not verify PR #${pr} head is unchanged: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    try {
      const current = await request("/commits/main");
      mainVerified = true;
      snapshot.remote.mainChangedDuringRead = current.sha !== head.sha;
      if (snapshot.remote.mainChangedDuringRead) warnings.push("main changed during inspection; re-run status before editing.");
    } catch (error) {
      warnings.push(`Could not verify main is unchanged: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      const currentPrs = await request("/pulls?state=open&per_page=100");
      if (!Array.isArray(currentPrs)) throw new Error("Unexpected final open PR response");
      prListVerified = true;
      const originalHeads = new Map(prs.map(entry => [entry.number, entry.head.sha]));
      snapshot.remote.prListChangedDuringRead = currentPrs.length !== prs.length ||
        currentPrs.some(entry => originalHeads.get(entry.number) !== entry.head?.sha);
      if (snapshot.remote.prListChangedDuringRead) warnings.push("Open PRs changed during inspection; re-run preflight.");
    } catch (error) {
      warnings.push(`Could not verify open PRs are unchanged: ${error instanceof Error ? error.message : String(error)}`);
    }
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
  }
  snapshot.remote.error = warnings.length ? warnings.join(" | ") : null;
  snapshot.remote.release = releaseEligibility({
    mainCommittedAt: snapshot.remote.mainCommittedAt,
    pullRequests: snapshot.remote.pullRequests,
    now,
    mainChangedDuringRead: snapshot.remote.mainChangedDuringRead,
    mainVerified,
    prListComplete: prListVerified && !snapshot.remote.prListChangedDuringRead &&
      snapshot.remote.pullRequests !== null && snapshot.remote.pullRequests.length < 100,
  });
  return snapshot;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const snapshot = await getSnapshot({ paths: args.paths, pr: args.pr });
  process.stdout.write(args.json ? JSON.stringify(snapshot, null, 2) + "\n" : formatReport(snapshot) + "\n");
  if (args.releaseGate && !snapshot.remote.release.allowed) process.exitCode = 2;
  if (args.summary && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, formatMarkdownSummary(snapshot));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`Could not inspect LifeOS: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
