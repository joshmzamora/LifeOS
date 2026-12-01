import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { planCanvasChanges } from "./canvas-bridge-plan.mjs";

const LIFEOS_ORIGIN = "https://lifeos.joshmzamora27.workers.dev";
const WORKSPACE = /^[a-zA-Z0-9_-]{8,128}$/;

async function jsonRequest(fetcher, url, workspace, body) {
  const response = await fetcher(url, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-lifeos-workspace": workspace, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`LifeOS request failed (${response.status})`);
  return response.json();
}

export async function syncCanvas({ canvas, workspace, fetcher = fetch, origin = LIFEOS_ORIGIN, allowLocalTest = false }) {
  if (!WORKSPACE.test(workspace ?? "")) throw new Error("A LifeOS workspace key is required.");
  if (origin !== LIFEOS_ORIGIN && !(allowLocalTest && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin))) throw new Error("Unsupported LifeOS origin.");
  const response = await canvas.callTool({ name: "canvas_upcoming", arguments: { days: 120, past_days: 60, include_events: false } });
  if (response.isError || !Array.isArray(response.content)) throw new Error("Canvas could not load assignments.");
  const content = response.content.find((item) => item.type === "text")?.text;
  const assignments = JSON.parse(content ?? "null");
  if (!Array.isArray(assignments)) throw new Error("Canvas returned an invalid assignment list.");
  const snapshot = await jsonRequest(fetcher, `${origin}/api/data`, workspace);
  if (!Array.isArray(snapshot.events)) throw new Error("LifeOS returned an invalid snapshot.");
  const changes = planCanvasChanges(assignments, snapshot.events);
  for (const intent of changes) {
    const command = {
      schemaVersion: 1, id: randomUUID(), receivedAt: new Date().toISOString(), input: { modality: "external" },
      source: { clientId: "lifeos-canvas-bridge", clientKind: "integration", implementation: "canvas-session-mcp" },
      intent, interpretation: { summary: "Sync a Canvas assignment deadline", extracted: [], missing: [], clarifications: [] },
    };
    const proposal = await jsonRequest(fetcher, `${origin}/api/commands/proposals`, workspace, { command });
    if (!proposal.id || proposal.status !== "ready_for_review") throw new Error("LifeOS could not prepare a Canvas change.");
    await jsonRequest(fetcher, `${origin}/api/proposals/${encodeURIComponent(proposal.id)}/apply`, workspace, {});
  }
  return { checked: assignments.length, changes: changes.length };
}

async function main() {
  const workspace = process.env.LIFEOS_WORKSPACE;
  if (!WORKSPACE.test(workspace ?? "")) throw new Error("Set LIFEOS_WORKSPACE to your LifeOS workspace key.");
  const cli = resolve(process.env.CANVAS_MCP_CLI ?? join(process.env.USERPROFILE ?? "", ".canvas-session-mcp", "app", "node_modules", "canvas-session-mcp", "bin", "cli.js"));
  const require = createRequire(cli);
  const { Client } = await import(pathToFileURL(require.resolve("@modelcontextprotocol/sdk/client/index.js")).href);
  const { StdioClientTransport } = await import(pathToFileURL(require.resolve("@modelcontextprotocol/sdk/client/stdio.js")).href);
  const transport = new StdioClientTransport({ command: process.execPath, args: [cli], cwd: dirname(cli), stderr: "pipe" });
  const client = new Client({ name: "lifeos-canvas-bridge", version: "1.0.0" });
  try {
    await client.connect(transport);
    const result = await syncCanvas({ canvas: client, workspace });
    process.stdout.write(`Canvas sync checked ${result.checked} items and applied ${result.changes} changes.\n`);
  } finally {
    await client.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => { process.stderr.write(`Canvas sync failed: ${error.message}\n`); process.exitCode = 1; });
}
