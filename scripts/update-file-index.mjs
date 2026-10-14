#!/usr/bin/env node
/** Regenerate the complete LifeOS file inventory, retaining authored descriptions. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "docs/FILE_INDEX.md");
const exclude = new Set([".git", "node_modules", ".next", ".open-next", ".wrangler", ".turbo", ".cache", "coverage", "dist", "build"]);
const files = [];
function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && exclude.has(entry.name)) continue;
    const full = join(directory, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && !/^\.env(?:\.|$)/.test(entry.name) && !entry.name.endsWith(".tsbuildinfo"))
      files.push(relative(root, full).replaceAll("\\", "/"));
  }
}
walk(root);
files.sort();
const previous = readFileSync(target, "utf8");
const known = new Map([...previous.matchAll(/^- `([^`]+)` — (.+)$/gm)].map(([, path, info]) => [path, info]));
function group(file) {
  const p = file.split("/");
  if (p.length === 1) return "Repository root";
  if (p[0] === ".github") return "GitHub automation and agent config";
  if (p[0] === "docs") return "Documentation";
  if (p[0] === "scripts") return "Developer tooling";
  if (p[0] === "packages") return p.slice(0, 3).join("/");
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
  if (generated !== previous) {
    console.error("File index is stale. Run npm run docs:index.");
    process.exitCode = 1;
  }
} else {
  writeFileSync(target, generated);
  console.log("Indexed " + files.length + " files.");
}
