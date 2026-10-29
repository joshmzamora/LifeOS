import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  checkResult, summarizeChecks, releaseEligibility, formatReport, formatMarkdownSummary, sourceOwner, classifyOverlap, parseArgs, getSnapshot,
} from "./agent-status.mjs";

test("checks remain tied to actual main commit status and check name", () => {
  const checks = [
    { name: "validate", status: "completed", conclusion: "failure" },
    { name: "Workers Builds: lifeos", status: "in_progress", conclusion: null },
  ];
  assert.deepEqual(summarizeChecks(checks), { ci: "failure", cloudflare: "pending" });
  assert.equal(checkResult([], "validate"), "missing");
  assert.equal(checkResult(null, "validate"), "unavailable");
});

test("report does not confuse successful build with verified production device", () => {
  const report = formatReport({
    asOf: "2026-10-18T00:00:00Z", paths: [],
    local: { branch: "agent/demo", sha: "abc", dirty: false },
    remote: {
      mainSha: "def", mainChangedDuringRead: false,
      pullRequests: [{ number: 12, draft: true, title: "Work", branch: "agent/work", headSha: "1234567890" }],
      checks: { ci: "success", cloudflare: "success" }, overlaps: null, error: null,
    },
  });
  assert.match(report, /Open PRs: #12 \(draft\) Work/);
  assert.match(report, /Live device\/app revision: unverified/);
  assert.match(report, /Main CI validate: success/);
});

test("planned paths yield deterministic exact and shared-owner review matches", () => {
  assert.equal(sourceOwner("apps/web/src/lib/gym/gym-model.ts"), "gym");
  assert.equal(sourceOwner("apps/web/src/components/gym-surface.tsx"), "gym");
  assert.deepEqual(classifyOverlap(
    ["apps/web/src/components/gym-surface.tsx", "apps/web/src/components/gym-history-view.tsx", "docs/FILE_INDEX.md"],
    ["apps/web/src/components/gym-surface.tsx", "apps/web/src/lib/gym/gym-model.ts"],
  ), {
    exact: ["apps/web/src/components/gym-surface.tsx"],
    related: ["apps/web/src/components/gym-history-view.tsx"],
  });
  assert.equal(sourceOwner("apps/web/src/components/calendar-visibility-controls.tsx"), "calendar");
  assert.equal(sourceOwner("apps/web/src/lib/planning/week-view-data.ts"), "calendar");
  assert.equal(sourceOwner("apps/web/src/lib/dates/calendar.ts"), "calendar");
  assert.equal(sourceOwner("apps/web/src/lib/integrations/calendar-feed/ics.ts"), "calendar");
  assert.equal(sourceOwner("apps/web/src/lib/hooks/use-lifeos-calendar-session.ts"), "calendar");
  assert.deepEqual(classifyOverlap(
    ["apps/web/src/components/calendar-visibility-controls.tsx", "apps/web/src/lib/planning/week-view-data.ts", "apps/web/src/components/navigation.tsx"],
    ["apps/web/src/lib/dates/calendar.ts"],
  ), {
    exact: [],
    related: ["apps/web/src/components/calendar-visibility-controls.tsx", "apps/web/src/lib/planning/week-view-data.ts"],
  });
  assert.equal(sourceOwner("scripts/agent-status.mjs"), null);
});

test("command-line paths are repository-relative, deduplicated and explicit", () => {
  assert.deepEqual(parseArgs(["--json", "--paths", "./a.ts,b.ts", "--path", "a.ts"]), { json: true, paths: ["a.ts", "b.ts"], pr: null, summary: false, releaseGate: false });
  assert.throws(() => parseArgs(["--paths", "../secrets"]), /repository-relative/);
  assert.throws(() => parseArgs(["--other"]), /Unknown argument/);
  assert.deepEqual(parseArgs(["--pr", "542", "--summary"]), { json: false, paths: [], pr: 542, summary: true, releaseGate: false });
  assert.throws(() => parseArgs(["--pr", "garbage"]), /positive integer/);
  assert.throws(() => parseArgs(["--pr", "0"]), /positive integer/);
});

test("GitHub snapshot pins checks to captured main and detects its movement", async () => {
  const seen = [];
  let mainReads = 0;
  const request = async path => {
    seen.push(path);
    if (path === "/commits/main") return { sha: ++mainReads === 1 ? "old-sha" : "new-sha" };
    if (path === "/pulls?state=open&per_page=100") return [
      { number: 7, title: "Gym", draft: true, head: { ref: "agent/gym", sha: "gym-sha", repo: { full_name: "joshmzamora/LifeOS" } }, html_url: "https://github.com/x/y/pull/7" },
      { number: 8, title: "Own PR", draft: false, head: { ref: "agent/mine", sha: "mine-sha", repo: { full_name: "joshmzamora/LifeOS" } }, html_url: "https://github.com/x/y/pull/8" },
    ];
    if (path === "/commits/old-sha/check-runs?per_page=100") return { check_runs: [{ name: "validate", status: "completed", conclusion: "success" }] };
    if (path === "/pulls/7/files?per_page=100&page=1") return [
      { filename: "apps/web/src/lib/gym/gym-model.ts" },
      { filename: "apps/web/src/components/gym-active-workout-view.tsx" },
    ];
    throw Error(`Unexpected API URL ${path}`);
  };
  const snapshot = await getSnapshot({
    token: "synthetic-test-token", request,
    local: { branch: "agent/mine", sha: "local", dirty: false },
    paths: ["apps/web/src/components/gym-surface.tsx"],
  });
  assert.equal(snapshot.remote.mainSha, "old-sha");
  assert.equal(snapshot.remote.mainChangedDuringRead, true);
  assert.equal(snapshot.remote.checks.ci, "success");
  assert.deepEqual(snapshot.remote.overlaps, [{ number: 7, branch: "agent/gym", exact: [], related: ["apps/web/src/components/gym-surface.tsx"], incomplete: false }]);
  assert.ok(!seen.some(path => path.includes("/pulls/8/files")));
  assert.match(formatReport(snapshot), /STALE SNAPSHOT/);
});

test("unavailable PR files cannot be mistaken for no overlaps", async () => {
  const snapshot = await getSnapshot({
    token: "synthetic-test-token",
    local: { branch: "agent/new", sha: "x", dirty: false },
    paths: ["apps/web/src/components/gym-surface.tsx"],
    request: async path => {
      if (path === "/commits/main") return { sha: "sha" };
      if (path.startsWith("/pulls?")) return [{ number: 3, title: "Unknown", draft: true, head: { ref: "agent/unknown", sha: "branch", repo: { full_name: "joshmzamora/LifeOS" } }, html_url: "#" }];
      if (path.includes("check-runs")) return { check_runs: [] };
      throw Error("File listing inaccessible");
    },
  });
  assert.equal(snapshot.remote.overlaps[0].incomplete, true);
  assert.match(snapshot.remote.error, /file inspection failed/);
});

test("CLI provides safe offline JSON without claiming private GitHub state", () => {
  const output = execFileSync(process.execPath, ["scripts/agent-status.mjs", "--json", "--paths", "apps/web/src/components/navigation.tsx"], {
    encoding: "utf8", env: { ...process.env, GH_TOKEN: "", GITHUB_TOKEN: "" }, timeout: 10000,
  });
  const snapshot = JSON.parse(output);
  assert.equal(snapshot.remote.repository, "joshmzamora/LifeOS");
  assert.equal(snapshot.remote.mainSha, null);
  assert.equal(snapshot.remote.overlaps, null);
  assert.match(snapshot.remote.error, /GitHub status unavailable/);
});

test("agent instructions agree with actual automatic CI trigger", () => {
  const workflow = readFileSync(".github/workflows/ci.yml", "utf8");
  const githubInstructions = readFileSync(".github/AGENTS.md", "utf8");
  const copilot = readFileSync(".github/copilot-instructions.md", "utf8");
  assert.match(workflow, /pull_request:/);
  assert.doesNotMatch(workflow, /^\s+push:/m); // Cloudflare already builds main pushes
  assert.match(workflow, /branches:\s*\n\s*- clean-main\s*\n\s*- main/);
  assert.match(githubInstructions, /automatically/);
  assert.match(copilot, /automatically/);
  assert.doesNotMatch(githubInstructions + copilot, /CI (?:is|runs) manual-only/);
});


test("pull-request mode derives actual changed files, excludes itself, and reports collisions", async () => {
  const seen = [];
  const pr1 = { number: 10, title: "Current", draft: false, head: { ref: "feat/a", sha: "start", repo: { full_name: "joshmzamora/LifeOS" } }, html_url: "#" };
  const pr2 = { number: 11, title: "Peer", draft: true, head: { ref: "feat/b", sha: "peer", repo: { full_name: "joshmzamora/LifeOS" } }, html_url: "#" };
  const request = async path => {
    seen.push(path);
    if (path === "/commits/main") return { sha: "stable" };
    if (path === "/pulls?state=open&per_page=100") return [pr1, pr2];
    if (path.includes("check-runs")) return { check_runs: [] };
    if (path === "/pulls/10/files?per_page=100&page=1") return [{ filename: "apps/web/src/components/gym-surface.tsx" }];
    if (path === "/pulls/11/files?per_page=100&page=1") return [{ filename: "apps/web/src/lib/gym/gym-model.ts" }];
    if (path === "/pulls/10") return pr1;
    throw Error("Unexpected GitHub path: " + path);
  };
  const snapshot = await getSnapshot({
    token: "mock-token", pr: 10, request,
    local: { branch: "", sha: "synthetic", dirty: false },
  });
  assert.deepEqual(snapshot.paths, ["apps/web/src/components/gym-surface.tsx"]);
  assert.equal(snapshot.remote.targetPr.headSha, "start");
  assert.equal(snapshot.remote.targetPrChangedDuringRead, false);
  assert.equal(snapshot.remote.overlaps.length, 1);
  assert.equal(snapshot.remote.overlaps[0].number, 11);
  assert.deepEqual(snapshot.remote.overlaps[0].related, snapshot.paths);
  assert.equal(seen.filter(x => x.startsWith("/pulls/10/files")).length, 1);
  assert.match(formatMarkdownSummary(snapshot), /#11/);
  assert.match(formatMarkdownSummary(snapshot), /Advisory only/);
});

test("updated PR head is detected and uninspected PR scope stays unknown", async () => {
  const pr = { number: 9, draft: false, title: "Moving", head: { ref: "feature", sha: "old", repo: { full_name: "joshmzamora/LifeOS" } }, html_url: "#" };
  const snapshot = await getSnapshot({
    token: "mock-token", pr: 9,
    local: { branch: "feature", sha: "local", dirty: false },
    request: async path => {
      if (path === "/commits/main") return { sha: "stable" };
      if (path === "/pulls?state=open&per_page=100") return [pr];
      if (path.includes("check-runs")) return { check_runs: [] };
      if (path.includes("/files?")) return [{ filename: "README.md" }];
      if (path === "/pulls/9") return { ...pr, head: { ...pr.head, sha: "new" } };
      throw Error("Unexpected path " + path);
    },
  });
  assert.equal(snapshot.remote.targetPrChangedDuringRead, true);
  assert.match(formatReport(snapshot), /STALE SNAPSHOT/);
  const unknown = await getSnapshot({
    token: "mock-token", pr: 404,
    local: { branch: "feature", sha: "local", dirty: false },
    request: async path => {
      if (path === "/commits/main") return { sha: "stable" };
      if (path === "/pulls?state=open&per_page=100") return [pr];
      if (path.includes("check-runs")) return { check_runs: [] };
      throw Error("Unexpected path " + path);
    },
  });
  assert.equal(unknown.remote.overlaps, null);
  assert.match(formatMarkdownSummary(unknown), /Unknown/);
});

test("workflow emits automatic advisory preflight on PRs using read-only token", () => {
  const workflow = readFileSync(".github/workflows/ci.yml", "utf8");
  assert.match(workflow, /pull-requests: read/);
  assert.match(workflow, /checks: read/);
  assert.match(workflow, /if: github.event_name == 'pull_request'/);
  assert.match(workflow, /agent-status\.mjs --pr/);
  assert.match(workflow, /GITHUB_STEP_SUMMARY|--summary/);
});

test("Markdown summary preserves normal source file names without mangling letters", () => {
  const snapshot = {
    asOf: "2026-10-18T00:00:00.000Z", pr: 2,
    paths: ["apps/web/src/components/navigation.tsx"],
    local: { branch: "agent/current", sha: "a", dirty: false },
    remote: {
      mainSha: "b", targetPr: { headSha: "c" },
      checks: { ci: "success", cloudflare: "pending" },
      overlaps: [{ number: 3, exact: ["apps/web/src/components/navigation.tsx"], related: [], incomplete: false }],
      mainChangedDuringRead: false, targetPrChangedDuringRead: false, error: null,
    },
  };
  const markdown = formatMarkdownSummary(snapshot);
  assert.match(markdown, /components\/navigation\.tsx/);
  assert.doesNotMatch(markdown, /components\/__avigatio_/);
});

test("shared release gate blocks recent main commits, open PRs, and stale/unknown snapshots", () => {
  const committedAt = "2026-10-26T09:18:39Z";
  const base = { mainCommittedAt: committedAt, pullRequests: [], now: "2026-10-26T15:18:38Z" };
  assert.deepEqual(releaseEligibility(base), {
    allowed: false, status: "blocked", reason: "Main committed within the past six hours",
    eligibleAt: "2026-10-26T15:18:39.000Z",
  });
  assert.equal(releaseEligibility({ ...base, now: "2026-10-26T15:18:39Z" }).allowed, true);
  assert.equal(releaseEligibility({ ...base, now: "2026-10-26T17:00:00Z", pullRequests: [{ number: 618 }] }).status, "blocked");
  assert.equal(releaseEligibility({ ...base, now: "2026-10-26T17:00:00Z", mainChangedDuringRead: true }).status, "unknown");
  assert.equal(releaseEligibility({ ...base, now: "2026-10-26T17:00:00Z", prListComplete: false }).status, "unknown");
  assert.equal(releaseEligibility({ ...base, mainCommittedAt: null }).allowed, false);
  assert.equal(releaseEligibility({ ...base, pullRequests: null }).status, "unknown");
  assert.equal(releaseEligibility({ ...base, now: "2026-10-26T08:00:00Z" }).status, "unknown");
});

test("snapshot exposes conservative release eligibility from actual GitHub commit time", async () => {
  const snapshot = await getSnapshot({
    token: "mock-token", now: "2026-10-26T16:00:00Z",
    local: { branch: "audit", sha: "local", dirty: false },
    request: async path => {
      if (path === "/commits/main") return { sha: "current", commit: { committer: { date: "2026-10-26T09:18:39Z" } } };
      if (path === "/pulls?state=open&per_page=100") return [];
      if (path.includes("check-runs")) return { check_runs: [] };
      throw Error("Unexpected path " + path);
    },
  });
  assert.equal(snapshot.remote.mainCommittedAt, "2026-10-26T09:18:39Z");
  assert.equal(snapshot.remote.release.allowed, true);
  assert.match(formatReport(snapshot), /Shared six-hour release gate: clear/);
  assert.match(formatMarkdownSummary(snapshot), /Shared six-hour release gate/);
});

test("release-gate CLI fails closed without GitHub credentials", () => {
  assert.equal(parseArgs(["--release-gate"]).releaseGate, true);
  assert.throws(() => execFileSync(process.execPath, ["scripts/agent-status.mjs", "--release-gate"], {
    encoding: "utf8", env: { ...process.env, GH_TOKEN: "", GITHUB_TOKEN: "" }, timeout: 10000,
    stdio: ["ignore", "pipe", "pipe"],
  }), error => error.status === 2);
});

test("final main verification failure blocks an otherwise clear release gate", async () => {
  let reads = 0;
  const snapshot = await getSnapshot({
    token: "mock-token", now: "2026-10-29T06:30:00Z",
    local: { branch: "audit", sha: "local", dirty: false },
    request: async path => {
      if (path === "/commits/main") {
        if (++reads === 2) throw new Error("main unavailable");
        return { sha: "stable", commit: { committer: { date: "2026-10-28T23:13:42Z" } } };
      }
      if (path === "/pulls?state=open&per_page=100") return [];
      if (path.includes("check-runs")) return { check_runs: [] };
      throw new Error("Unexpected request " + path);
    },
  });
  assert.equal(snapshot.remote.release.allowed, false);
  assert.equal(snapshot.remote.release.status, "unknown");
  assert.match(snapshot.remote.error, /Could not verify main/);
});

test("new competing PR or failed final PR lookup blocks release", async () => {
  for (const mode of ["new-pr", "lookup-failure"]) {
    let reads = 0;
    const snapshot = await getSnapshot({
      token: "mock-token", now: "2026-10-29T06:30:00Z",
      local: { branch: "audit", sha: "local", dirty: false },
      request: async path => {
        if (path === "/commits/main") {
          return { sha: "stable", commit: { committer: { date: "2026-10-28T23:13:42Z" } } };
        }
        if (path === "/pulls?state=open&per_page=100") {
          if (++reads === 1) return [];
          if (mode === "lookup-failure") throw new Error("PR lookup unavailable");
          return [{ number: 642, head: { sha: "competing-head" } }];
        }
        if (path.includes("check-runs")) return { check_runs: [] };
        throw new Error("Unexpected request " + path);
      },
    });
    assert.equal(snapshot.remote.release.allowed, false, mode);
    assert.equal(snapshot.remote.release.status, "unknown", mode);
    if (mode === "new-pr") {
      assert.equal(snapshot.remote.prListChangedDuringRead, true);
      assert.match(formatReport(snapshot), /STALE SNAPSHOT: Open PRs changed/);
    } else {
      assert.match(snapshot.remote.error, /Could not verify open PRs/);
    }
  }
});
