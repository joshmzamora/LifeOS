#!/usr/bin/env node
/** Generate the tracked-file index deterministically, retaining authored descriptions. */
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "docs/FILE_INDEX.md");
// Use the Git index, never a whole-directory crawl. This ignores untracked scratch
// files, .env.local, build outputs, and other accidental machine-local content.
// Stage new source files before regenerating the file map.
const files = execFileSync("git", ["-C", root, "ls-files", "--cached", "-z"], {
  encoding: "utf8",
}).split("\0").filter(Boolean).sort();
const previous = readFileSync(target, "utf8");
const known = new Map([...previous.matchAll(/^- `([^`]+)` — (.+)$/gm)].map(([, path, info]) => [path, info]));
function group(file) {
  const p = file.split("/");
  if (p.length === 1) return "Repository root";
  if (p[0] === ".github") return "GitHub automation and agent config";
  if (p[0] === "docs") return "Documentation";
  if (p[0] === "scripts") return "Developer tooling";
  if (p[0] === "packages") return p.slice(0, 2).join("/");
  if (file.startsWith("apps/web/src/lib/")) return p.slice(0, 5).join("/");
  if (file.startsWith("apps/web/src/app/api/")) return "apps/web/src/app/api";
  if (file.startsWith("apps/web/src/")) return p.slice(0, 4).join("/");
  if (file.startsWith("apps/web/public/")) return "apps/web/public";
  return "apps/web and tooling";
}
const groups = new Map();
for (const file of files) {
  const heading = group(file);
  if (!groups.has(heading)) groups.set(heading, []);
  groups.get(heading).push(file);
}
const output = [
  "# Complete LifeOS file index",
  "",
  "Generated inventory of repository files. Descriptions are maintained by humans and preserved by `npm run docs:index`. Use this for navigation, not as a replacement for reading source and scoped `AGENTS.md`.",
  "",
  "**Coverage:** " + files.length + " files in " + groups.size + " sections (including this index).",
  "",
];
for (const [heading, members] of groups) {
  output.push("## " + heading, "");
  for (const file of members) output.push("- `" + file + "` — " + (known.get(file) ?? "New file: document its purpose and owner before merging."));
  output.push("");
}
const generated = output.join("\n") + "\n";
if (process.argv.includes("--check")) {
  const placeholders = generated.includes("New file: document its purpose and owner before merging.");
  if (generated !== previous || placeholders) {
    console.error(placeholders
      ? "File index contains undocumented new entries; describe them before merging."
      : "File index is stale. Stage new files and run npm run docs:index.");
    process.exitCode = 1;
  }
} else {
  writeFileSync(target, generated);
  console.log("Indexed " + files.length + " files.");
}
