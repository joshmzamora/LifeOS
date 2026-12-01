import { it } from "node:test";
import assert from "node:assert/strict";
import { syncCanvas } from "./canvas-bridge.mjs";

const item = { type: "assignment", course_id: 1, id: 2, course: "PHYS", title: "Homework", due: "2026-12-03T05:59:59Z", submitted: false };
const canvas = { callTool: async () => ({ content: [{ type: "text", text: JSON.stringify([item]) }] }) };

it("creates and applies a proposal using the scoped workspace", async () => {
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith("/api/data")) return Response.json({ events: [] });
    if (url.endsWith("/api/commands/proposals")) return Response.json({ id: "proposal-1", status: "ready_for_review" });
    return Response.json({ status: "applied" });
  };
  const result = await syncCanvas({ canvas, workspace: "workspace-123", fetcher });
  assert.deepEqual(result, { checked: 1, changes: 1 });
  assert.equal(requests.length, 3);
  assert.ok(requests.every((request) => request.options.headers["x-lifeos-workspace"] === "workspace-123"));
  assert.equal(JSON.parse(requests[1].options.body).command.intent.event.start, "2026-12-03T05:59:59.000Z");
});

it("makes no LifeOS requests after a Canvas error or to a different origin", async () => {
  let calls = 0;
  const fetcher = async () => { calls++; throw new Error("unexpected"); };
  await assert.rejects(syncCanvas({ canvas: { callTool: async () => ({ isError: true, content: [] }) }, workspace: "workspace-123", fetcher }));
  await assert.rejects(syncCanvas({ canvas, workspace: "workspace-123", fetcher, origin: "https://example.com" }));
  assert.equal(calls, 0);
});
