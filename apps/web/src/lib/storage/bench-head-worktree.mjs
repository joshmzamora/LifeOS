/**
 * Reproduce HEAD vs live worktree CPU costs without checking out, installing,
 * building or editing either version. From the repository root:
 *   node --no-warnings apps/web/src/lib/storage/bench-head-worktree.mjs
 * Requires Node 22.23+ (node:module.stripTypeScriptTypes).
 * Compares the real module exports; the hook's surrounding signature checks
 * follow its HEAD/worktree source (asserted below).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));
const baselineRef = process.argv[2] ?? "0ef42e04";
const sources = {
  model: "apps/web/src/lib/todos/simple-todo-model.ts",
  shared: "apps/web/src/lib/storage/shared-todos.ts",
  hook: "apps/web/src/lib/hooks/use-shared-todos.ts",
};
function source(path, revision) {
  return revision === "HEAD"
    ? execFileSync("git", ["-C", root, "show", `${baselineRef}:${path}`], { encoding: "utf8" })
    : readFileSync(new URL(`../../../../../${path}`, import.meta.url), "utf8");
}
async function moduleAt(path, revision) {
  const js = stripTypeScriptTypes(source(path, revision));
  return await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
}
const [headModel, workModel, headShared, workShared] = await Promise.all([
  moduleAt(sources.model, "HEAD"), moduleAt(sources.model, "WORKTREE"),
  moduleAt(sources.shared, "HEAD"), moduleAt(sources.shared, "WORKTREE"),
]);
assert.match(source(sources.hook, "HEAD"), /JSON\.stringify\(base\.current\.tasks\)/);
assert.match(source(sources.hook, "HEAD"), /const signature = JSON\.stringify\(next\)/);
assert.match(source(sources.hook, "WORKTREE"), /sameTodoTaskList\(base\.current\.tasks, snapshot\.tasks\)/);
assert.match(source(sources.hook, "WORKTREE"), /shareTodoTaskReferences\(renderedTasks\.current, next\)/);

function tasksFor(count) {
  return Array.from({ length: count }, (_, index) => {
    const category = index % 20;
    const list = category < 8 ? "" : category < 12 ? "LifeOS list: academic:phys2325"
      : category < 15 ? "LifeOS list: academic:engr2300"
        : category < 17 ? "LifeOS list: personal:Research"
          : category === 19 ? "LifeOS list: future:unknown" : "LifeOS list: personal";
    const order = index % 3 === 0 ? `LifeOS order: ${(index * 7919) % count}`
      : index % 17 === 0 ? "LifeOS order: invalid" : "";
    const notes = [list, `Remember notes ${index % 13}`, order, `Details for task ${index}`]
      .filter(Boolean).join("\n");
    return {
      id: `task-${index}`, title: `Task ${index}`, completed: category === 18,
      priority: ["high", "normal", "low"][index % 3], schedulingType: "flexible",
      createdAt: new Date(1730000000000 + index * 1000).toISOString(),
      updatedAt: new Date(1740000000000 + index * 1000).toISOString(),
      ...(category === 18 ? { completedAt: new Date(1750000000000 + index * 1000).toISOString() } : {}),
      ...(index % 5 === 0 ? { due: "invalid" } : index % 4 === 0 ? {}
        : { due: new Date(1760000000000 + (index * 73 % count) * 60000).toISOString() }),
      notes,
      source: { kind: "manual", provider: "web" },
      auditTrail: [{ id: `audit-${index}`, at: "2026-11-30T12:00:00Z", actor: "user", action: "create" }],
    };
  });
}
function modelShape(model) {
  return {
    personal: model.personal.map(t => t.id),
    personalLists: [...model.personalLists].map(([name, ts]) => [name, ts.map(t => t.id)]),
    academic: [...model.academic].map(([name, ts]) => [name, ts.map(t => t.id)]),
    completed: model.completed.map(t => t.id),
    counts: [model.openCount, model.personalOpenCount, model.academicOpenCount],
  };
}

let sink = 0;
function sample(operation, repeats) {
  for (let i = 0; i < 7; i++) sink += Number(Boolean(operation()));
  const durations = [];
  for (let round = 0; round < 7; round++) {
    const start = performance.now();
    for (let index = 0; index < repeats; index++) sink += Number(Boolean(operation()));
    durations.push((performance.now() - start) * 1000 / repeats);
  }
  durations.sort((a, b) => a - b);
  return durations[3];
}
function print(count, label, baseline, optimized, repeats) {
  // Alternate run order by row so JIT/clock warm-up is not always given to the same revision.
  const flip = rows++ % 2 === 1;
  const oldUs = flip ? undefined : sample(baseline, repeats);
  const newUs = sample(optimized, repeats);
  const oldFinal = oldUs ?? sample(baseline, repeats);
  console.log(`${String(count).padStart(5)} ${label.padEnd(26)} ${oldFinal.toFixed(1).padStart(9)} ${newUs.toFixed(1).padStart(9)} ${(oldFinal / newUs).toFixed(2).padStart(7)}x`);
}
let rows = 0;
console.log("tasks operation                     HEAD µs     WT µs    ratio");
for (const count of [1000, 5000]) {
  const previous = tasksFor(count);
  const equal = structuredClone(previous);
  const changed = structuredClone(previous);
  changed[count - 1].notes += "\nEdited on another device"; // Same updatedAt, real value change.
  const head = headModel.buildTodoTaskModel(previous);
  const work = workModel.buildTodoTaskModel(previous);
  assert.deepStrictEqual(modelShape(head), modelShape(work));
  assert.equal(work.personal[0], previous.find(item => item.id === work.personal[0].id));

  const oldSignature = JSON.stringify(previous);
  const headRedraw = incoming => {
    const signature = JSON.stringify(incoming);
    return signature === oldSignature ? previous : headShared.shareTodoTaskReferences(previous, incoming);
  };
  const workRedraw = incoming => workShared.shareTodoTaskReferences(previous, incoming);
  assert.strictEqual(headRedraw(equal), previous);
  assert.strictEqual(workRedraw(equal), previous);
  assert.deepStrictEqual(headRedraw(changed), workRedraw(changed));
  assert.equal(workShared.sameTodoTaskList(previous, equal), true);
  assert.equal(workShared.sameTodoTaskList(previous, changed), false);

  const modelRepeats = count === 1000 ? 35 : 8;
  const reconcileRepeats = count === 1000 ? 50 : 12;
  print(count, "buildTodoTaskModel", () => headModel.buildTodoTaskModel(previous), () => workModel.buildTodoTaskModel(previous), modelRepeats);
  print(count, "snapshot same", () => JSON.stringify(previous) !== JSON.stringify(equal), () => !workShared.sameTodoTaskList(previous, equal), reconcileRepeats);
  print(count, "snapshot changed", () => JSON.stringify(previous) !== JSON.stringify(changed), () => !workShared.sameTodoTaskList(previous, changed), reconcileRepeats);
  print(count, "redraw same", () => headRedraw(equal), () => workRedraw(equal), reconcileRepeats);
  print(count, "redraw changed", () => headRedraw(changed), () => workRedraw(changed), reconcileRepeats);
  const reordered = [...previous].reverse();
  assert.equal(workShared.sameTodoTaskList(previous, reordered), false);
  assert.deepStrictEqual(headRedraw(reordered), workRedraw(reordered));
}
console.log(`HEAD = ${execFileSync("git", ["-C", root, "rev-parse", "--short", baselineRef], { encoding: "utf8" }).trim()}; model output + reconciliation equivalence verified. sink=${sink}`);
