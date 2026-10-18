import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { checkResult, summarizeChecks, formatReport } from "./agent-status.mjs";

test("checks remain tied to actual name and status", () => {
  const checks = [
    { name: "validate", status: "completed", conclusion: "failure" },
    { name: "Workers Builds: lifeos", status: "in_progress", conclusion: null },
  ];
  assert.deepEqual(summarizeChecks(checks), { ci: "failure", cloudflare: "pending" });
  assert.equal(checkResult([], "validate"), "missing");
  assert.equal(checkResult(null, "validate"), "unavailable");
});

test("report never equates a passed Cloudflare check with a verified device", () => {
  const report = formatReport({
    asOf: "2026-10-18T00:00:00Z",
    local: { branch: "agent/demo", sha: "abc", dirty: false },
    remote: {
      mainSha: "def",
      pullRequests: [{ number: 12, draft: true, title: "Work", branch: "agent/work" }],
      checks: { ci: "success", cloudflare: "success" },
      error: null,
    },
  });
  assert.match(report, /Open PRs: #12 \(draft\) Work/);
  assert.match(report, /Live device\/app revision: unverified/);
});

test("CLI provides parseable offline JSON without a token or remote claims", () => {
  const output = execFileSync(process.execPath, ["scripts/agent-status.mjs", "--json"], {
    encoding: "utf8",
    env: { ...process.env, GH_TOKEN: "", GITHUB_TOKEN: "" },
    timeout: 10000,
  });
  const snapshot = JSON.parse(output);
  assert.equal(snapshot.remote.repository, "joshmzamora/LifeOS");
  assert.equal(snapshot.remote.mainSha, null);
  assert.equal(snapshot.remote.checks.cloudflare, "unavailable");
  assert.match(snapshot.remote.error, /GitHub private-repo status not fetched/);
});
