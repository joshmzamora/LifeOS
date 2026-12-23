// A Next page names only its initial scripts. The other tabs and editors load chunks on demand.
// Ship their URLs with this exact OpenNext build, without importing those modules at startup.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = ".open-next/assets";
const build = readFileSync(join(root, "BUILD_ID"), "utf8").trim();
const html = readFileSync(".next/server/app/index.html", "utf8");
const files = readdirSync(join(root, "_next/static/chunks"), { recursive: true })
  .filter(name => /\.(js|css)$/.test(name))
  .map(name => "/_next/static/chunks/" + name.replaceAll("\\", "/"))
  .sort();
if (!build || !html.includes(build) || !files.some(file => file.endsWith(".js") && !html.includes(file))) {
  throw new Error("The Pod home page and lazy chunks could not be matched to this build.");
}
writeFileSync(join(root, "pod-assets.json"), JSON.stringify({ build, files }));
console.log(`Offline launch: ${files.length} scripts and styles for ${build}`);
