// Writes every picture of the Pod mark: the app icons, and the launch images iOS shows while an
// installed app starts. A launch image is the first frame of the in-app opening, so there is no cut.
//
// Usage (from apps/web, with a local Worker running, e.g. `node e2e/start-worker.mjs`):
//   node scripts/generate-brand-images.mjs [baseUrl]
// Re-run after changing src/lib/brand/mark.ts or the look of the opening. Needs Node 22.18 or later.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { DEFAULT_ICON, ICON_COLOR_IDS, ICON_COLORS, ICON_IDS, ICON_STYLES, parseIcon } from "../src/lib/brand/mark.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public");
const base = process.argv[2] ?? "http://127.0.0.1:8788";

/** `radius` rounds the corners where the system doesn't; `scale` keeps the drawing inside a maskable icon's safe circle. */
function icon(look, { radius = 0, scale = .9 } = {}) {
  const colors = ICON_COLORS[look.color];
  const { paths, width, circles } = ICON_STYLES[look.style];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="${radius}" fill="${colors.ground}"/>`
    + `<g transform="translate(50 50) scale(${scale}) translate(-50 -50)" fill="none" stroke-linecap="round">`
    + (paths.length ? `<path d="${paths.join("")}" stroke="${colors.letter}" stroke-width="${width}"/>` : "")
    + circles.map(({ cx, cy, r, width: stroke, part }) => `<circle cx="${cx}" cy="${cy}" r="${r}" stroke="${colors[part]}" stroke-width="${stroke}"/>`).join("")
    + "</g></svg>\n";
}
writeFileSync(join(out, "icon.svg"), icon(DEFAULT_ICON, { radius: 22.5 }));

// Portrait CSS size and pixel ratio for every iPhone that can install LifeOS.
const DEVICES = [
  { width: 440, height: 956, ratio: 3, name: "Pro Max 16–17" },
  { width: 430, height: 932, ratio: 3, name: "Pro Max / Plus 14–15, 16 Plus" },
  { width: 428, height: 926, ratio: 3, name: "Pro Max 12–13, 14 Plus" },
  { width: 420, height: 912, ratio: 3, name: "Air" },
  { width: 414, height: 896, ratio: 3, name: "XS Max, 11 Pro Max" },
  { width: 414, height: 896, ratio: 2, name: "XR, 11" },
  { width: 402, height: 874, ratio: 3, name: "Pro 16–17, 17" },
  { width: 393, height: 852, ratio: 3, name: "14 Pro, 15, 15 Pro, 16" },
  { width: 390, height: 844, ratio: 3, name: "12, 13, 14, 16e" },
  { width: 375, height: 812, ratio: 3, name: "X, XS, 11 Pro, 12–13 mini" },
  { width: 375, height: 667, ratio: 2, name: "SE 2–3, 8" },
];

const browser = await chromium.launch();
const still = await browser.newPage();
const icons = join(out, "icons");
rmSync(icons, { recursive: true, force: true });
mkdirSync(icons, { recursive: true });
/** The default icon keeps its old addresses too: installed copies and saved pages ask for them. */
const files = [
  ...ICON_IDS.flatMap((id) => [[`icons/${id}-180.png`, id, 180, {}], [`icons/${id}-192.png`, id, 192, { radius: 22.5 }], [`icons/${id}-512.png`, id, 512, { radius: 22.5 }], [`icons/${id}-maskable.png`, id, 512, { scale: .72 }]]),
  ["apple-touch-icon.png", "pod-word", 180, {}], ["icon-192.png", "pod-word", 192, { radius: 22.5 }], ["icon-512.png", "pod-word", 512, { radius: 22.5 }], ["icon-maskable-512.png", "pod-word", 512, { scale: .72 }],
];
for (const [file, id, size, options] of files) {
  await still.setViewportSize({ width: size, height: size });
  await still.setContent(`<style>*{margin:0}svg{display:block;width:100vw}</style>${icon(parseIcon(id), options)}`);
  await still.screenshot({ path: join(out, file), omitBackground: true });
}
await still.close();

const launch = join(out, "launch");
rmSync(launch, { recursive: true, force: true });
mkdirSync(launch, { recursive: true });
const entries = [];
for (const { width, height, ratio } of DEVICES) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: ratio, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  // Reduced motion holds the opening on its first frame, and without scripts nothing ends it.
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/*.js*", (route) => route.abort());
  await page.addInitScript(() => localStorage.setItem("pod.front-door.v1", "1"));
  await page.goto(base, { waitUntil: "load" });
  await page.evaluate(() => { document.documentElement.dataset.lifeosStandalone = "true"; });
  // No "@" in the name: the Worker answers it with a redirect to %40 instead of the image.
  const file = `${width}x${height}-${ratio}x.png`;
  for (const color of ICON_COLOR_IDS) {
    await page.evaluate((id) => { document.documentElement.dataset.lifeosIcon = id; }, color);
    await page.waitForTimeout(120);
    await page.screenshot({ path: join(launch, `${color}-${file}`) });
  }
  entries.push({
    file,
    media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`,
  });
  await context.close();
}
await browser.close();

writeFileSync(join(root, "src", "app", "apple-startup-images.ts"), `// Generated by scripts/generate-brand-images.mjs; do not edit by hand.
// iOS shows the matching image while an installed Pod starts: /launch/<icon color>-<file>.
export const APPLE_STARTUP_IMAGES: Array<{ file: string; media: string }> = ${JSON.stringify(entries, null, 2)};
`);
console.log(`Wrote ${files.length} icons and ${entries.length * ICON_COLOR_IDS.length} launch images`);
