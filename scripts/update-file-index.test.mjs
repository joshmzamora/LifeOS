import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const source = join(dirname(fileURLToPath(import.meta.url)), "update-file-index.mjs");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "lifeos-index-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "docs"));
  mkdirSync(join(root, "src"));
  copyFileSync(source, join(root, "scripts/update-file-index.mjs"));
  writeFileSync(join(root, "docs/FILE_INDEX.md"), "# Complete LifeOS file index\n");
  writeFileSync(join(root, "src/example.ts"), "export const example = true;\n");
  execFileSync("git", ["init", "-q", root]);
  execFileSync("git", ["-C", root, "add", "."]);
  const run = (...args) => spawnSync(process.execPath, ["scripts/update-file-index.mjs", ...args], {
    cwd: root, encoding: "utf8",
  });
  const index = () => readFileSync(join(root, "docs/FILE_INDEX.md"), "utf8");
  return { root, run, index };
}

test("tracks only staged files and preserves existing descriptions", t => {
  const f = fixture(t);
  assert.equal(f.run().status, 0);
  let content = f.index().replace(
    "New file: document its purpose and owner before merging.",
    "Project file index with documented owner.",
  );
  writeFileSync(join(f.root, "docs/FILE_INDEX.md"), content);
  // An unrelated local scratch file must not appear or invalidate --check.
  writeFileSync(join(f.root, "src/scratch.ts"), "not committed");
  assert.equal(f.run("--check").status, 1); // Two other newly-indexed files still need descriptions.
  content = f.index().replaceAll(
    "New file: document its purpose and owner before merging.",
    "Documented tracked fixture file.",
  );
  writeFileSync(join(f.root, "docs/FILE_INDEX.md"), content);
  assert.equal(f.run("--check").status, 0);
  assert.equal(f.run().status, 0);
  assert.equal(f.index(), content);
  assert.ok(!f.index().includes("scratch.ts"));
});

test("requires new staged files to have human descriptions", t => {
  const f = fixture(t);
  assert.equal(f.run().status, 0);
  writeFileSync(join(f.root, "docs/FILE_INDEX.md"), f.index().replaceAll(
    "New file: document its purpose and owner before merging.",
    "Documented tracked fixture file.",
  ));
  assert.equal(f.run("--check").status, 0);

  writeFileSync(join(f.root, "src/new.ts"), "export const newer = true;\n");
  assert.equal(f.run("--check").status, 0); // Untracked is intentionally ignored.
  execFileSync("git", ["-C", f.root, "add", "src/new.ts"]);
  assert.equal(f.run("--check").status, 1);
  assert.equal(f.run().status, 0);
  assert.ok(f.index().includes("src/new.ts"));
  assert.equal(f.run("--check").status, 1); // Placeholder must be replaced.
  writeFileSync(join(f.root, "docs/FILE_INDEX.md"), f.index().replace(
    "New file: document its purpose and owner before merging.",
    "New module and its intended responsibility.",
  ));
  assert.equal(f.run("--check").status, 0);
});

test("drops deleted paths and is stable when rerun", t => {
  const f = fixture(t);
  assert.equal(f.run().status, 0);
  writeFileSync(join(f.root, "docs/FILE_INDEX.md"), f.index().replaceAll(
    "New file: document its purpose and owner before merging.",
    "Documented tracked fixture file.",
  ));
  execFileSync("git", ["-C", f.root, "rm", "-f", "-q", "src/example.ts"]);
  assert.equal(f.run("--check").status, 1);
  assert.equal(f.run().status, 0);
  assert.ok(!f.index().includes("src/example.ts"));
  const snapshot = f.index();
  assert.equal(f.run("--check").status, 0);
  assert.equal(f.run().status, 0);
  assert.equal(f.index(), snapshot);
});
