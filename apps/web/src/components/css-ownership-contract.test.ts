import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readSource } from "@/test/read-source";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);
const sourceDirectory = fileURLToPath(new URL("../", import.meta.url));

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

function sourcePath(path: string): string {
  return relative(sourceDirectory, path).replaceAll("\\", "/");
}

/** Selectors that use :hover outside an `@media (hover: hover)` block. */
function unguardedHoverSelectors(css: string): string[] {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const found: string[] = [];
  const stack: boolean[] = [];
  let prelude = "";
  for (const char of source) {
    if (char === "{") {
      const head = prelude.trim();
      const hoverMedia = /^@media[^{]*\(\s*hover\s*:\s*hover\s*\)/.test(head);
      if (!head.startsWith("@") && head.includes(":hover") && !stack.includes(true)) found.push(head.replace(/\s+/g, " "));
      stack.push(hoverMedia);
      prelude = "";
    } else if (char === "}") {
      stack.pop();
      prelude = "";
    } else if (char === ";") {
      prelude = "";
    } else {
      prelude += char;
    }
  }
  return found;
}

describe("LifeOS stylesheet ownership contract", () => {
  it("keeps :hover styles behind @media (hover: hover) so taps never leave controls highlighted", () => {
    expect(unguardedHoverSelectors(read("../app/lifeos.css"))).toEqual([]);
    expect(unguardedHoverSelectors(".a:hover { color: red; } @media (hover: hover) { .b:hover { color: red; } }")).toEqual([".a:hover"]);
  });

  it("keeps one root CSS entrypoint with ordered owned layers", () => {
    const files = filesUnder(sourceDirectory);
    expect(files.filter((path) => path.endsWith(".css")).map(sourcePath).sort()).toEqual([
      "app/lifeos.css",
      "app/styles/components.css",
      "app/styles/desktop.css",
      "app/styles/foundation.css",
      "app/styles/glass.css",
      "app/styles/mobile.css",
      "app/styles/product.css",
    ].sort());

    const cssImports = files.filter((path) => /\.tsx?$/.test(path)).flatMap((path) => {
      const source = readFileSync(path, "utf8");
      return [...source.matchAll(/^\s*import\s+(?:[^\n]*?\s+from\s+)?["']([^"']+\.css)["'];?/gm)]
        .map((match) => `${sourcePath(path)}:${match[1]}`);
    });
    expect(cssImports).toEqual(["app/layout.tsx:./lifeos.css"]);

    const entrypoint = readFileSync(new URL("../app/lifeos.css", import.meta.url), "utf8");
    expect([...entrypoint.matchAll(/@import\s+["']([^"']+[.]css)["']/g)].map((match) => match[1])).toEqual([
      "./styles/foundation.css",
      "./styles/mobile.css",
      "./styles/desktop.css",
      "./styles/components.css",
      "./styles/product.css",
      "./styles/glass.css",
    ]);
  });

  it("keeps the Liquid Glass layer phone-only, blur-frugal and transparency-safe", () => {
    const glass = readFileSync(new URL("../app/styles/glass.css", import.meta.url), "utf8");
    const phoneBlock = "@media (max-width: 720px), (max-width: 1024px) and (max-height: 500px) and (orientation: landscape) {";
    // Every rule lives in the phone block or the reduced-transparency fallback.
    expect([...glass.matchAll(/^@media[^{]+\{/gm)].map((match) => match[0])).toEqual([
      phoneBlock,
      "@media (prefers-reduced-transparency: reduce) {",
    ]);
    expect(glass).not.toContain("data-lifeos-desktop-web");
    // Real blur is reserved for floating chrome (dock, toasts, sticky nav); scrolling cards use fills only.
    const blurred = [...glass.matchAll(/^ {2}([^{}\r\n]+) \{[^}]*backdrop-filter:/gm)].map((match) => match[1].trim());
    expect(blurred.length).toBeGreaterThan(0);
    for (const selector of blurred) {
      expect(selector).toMatch(/mobile-nav-wrap|mobile-quick-add|simple-todo-view_message|gym-surface_bottomTabs|gym-session-action-dock|settings-workspace_sectionNav/);
    }
    // The toolchain adds the -webkit- prefix; a hand-written pair gets collapsed to the prefixed one.
    expect(glass).not.toContain("-webkit-backdrop-filter");
    expect(glass).toContain("--glass-blur: none;");
    expect(glass).toContain("--glass-fill: var(--surface);");
  });

  it("does not read removed stylesheets in any source regression test", () => {
    const obsoleteReads = filesUnder(sourceDirectory)
      .filter((path) => path.endsWith(".test.ts") || path.endsWith(".test.tsx"))
      .flatMap((path) => {
        const source = readFileSync(path, "utf8");
        return [...source.matchAll(/\bread\(\s*["']([^"']+[.]css)["']\s*\)/g)]
          .filter((match) => !match[1].endsWith("/lifeos.css"))
          .map((match) => sourcePath(path) + ": " + match[1]);
      });
    expect(obsoleteReads).toEqual([]);
  });

  it("defines shared page title and segmented navigation styles in the logical CSS bundle", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".app-shell .lifeos-page-title {");
    expect(css).toContain(":is(.lifeos-segmented, .settings-workspace_sectionNav, .week-view_controls) {");
    expect(css).toContain("--lifeos-page-title-size:");
    expect(css).toContain("--lifeos-segment-height:");
    expect(css).toContain("env(safe-area-inset-bottom)");
    expect(css).not.toContain(":global(");
    expect(css).not.toMatch(/@import\s+["'][^"']+\.css/);
  });

  it("softens content segmented selections without moving layout or changing the bottom dock", () => {
    const css = read("../app/lifeos.css");
    const start = css.indexOf("/* Content-only segmented selection feedback; never animate primary navigation. */");
    const end = css.indexOf("/* Single compiled LifeOS component styles.", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const motion = css.slice(start, end);
    expect(motion).toContain("body .workspace :is(.lifeos-segmented, .settings-workspace_sectionNav) > :is(button, a)");
    expect(motion).toContain("transition: background-color 140ms ease-out, color 140ms ease-out, box-shadow 140ms ease-out;");
    expect(motion).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toContain("@media (prefers-reduced-motion: reduce)");
    expect(motion).toContain("transition: none;");
    expect(motion).not.toMatch(/transform|translate|scale|mobile-nav|navigation-simple/);
  });

  it("animates only enabled workspace actions without moving or changing primary navigation", () => {
    const css = read("../app/lifeos.css");
    const start = css.indexOf("/* Workspace action feedback only; the primary navigation dock is excluded. */");
    const end = css.indexOf("/* ===== appearance-preference component layout and states ===== */", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const motion = css.slice(start, end);
    expect(motion).toContain("body .workspace .lifeos-action:not(:disabled)");
    expect(motion).toContain("transition: background-color 130ms ease-out, border-color 130ms ease-out, opacity 100ms ease-out;");
    expect(motion).toContain(".lifeos-action:not(:disabled):active");
    expect(motion).toContain("opacity: .84;");
    expect(motion).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toContain("@media (prefers-reduced-motion: reduce)");
    expect(motion).toContain("transition: none;");
    expect(motion).not.toMatch(/transform|translate|scale|mobile-nav|navigation-simple|sidebar/);
  });

  it("keeps To Do checkbox motion subtle, content-scoped and reduced-motion-safe", () => {
    const css = read("../app/lifeos.css");
    const start = css.indexOf("/* To Do completion feedback stays inside checklist controls, never primary navigation. */");
    const end = css.indexOf(".todo-task-copy {", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const motion = css.slice(start, end);
    expect(motion).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toContain(".simple-todo-view_view .simple-todo-view_check::before");
    expect(motion).toContain("transition: background-color 140ms ease-out, border-color 140ms ease-out, transform 100ms ease-out;");
    expect(motion).toContain(".simple-todo-view_view .simple-todo-view_check:active::before");
    expect(motion).toContain("transform: scale(.9);");
    expect(motion).toContain(".simple-todo-view_view .simple-todo-view_itemText");
    expect(motion).toContain("transition: color 140ms ease-out;");
    expect(motion).not.toMatch(/mobile-nav|navigation-simple|sidebar|bottomTabs|bottom-tabs/);
    expect(motion).not.toMatch(/(?:width|height|margin|padding|position):/);
    const taskList = read("./simple-todo-task-list.tsx");
    expect(taskList).toContain("data-done={task.completed}");
    expect(taskList).toContain('data-lifeos-task-toggle="true"');
  });

  it("keeps To Do row feedback fast, touch-safe and isolated from navigation", () => {
    const css = read("../app/lifeos.css");
    const start = css.indexOf("/* To Do task-row press and desktop options feedback; never primary navigation. */");
    const end = css.indexOf(".simple-todo-view_completedDocument {", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const motion = css.slice(start, end);
    expect(motion).toContain(".simple-todo-view_view .simple-todo-view_item:active");
    expect(motion).toContain("background-color: color-mix(in srgb, var(--ink) 6%, transparent);");
    expect(motion).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toContain("transition: background-color 120ms ease-out;");
    expect(motion).toContain("@media (prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)");
    expect(motion).toContain("transition: opacity 120ms ease-out;");
    expect(motion).not.toMatch(/mobile-nav|navigation-simple|sidebar|bottomTabs|bottom-tabs/);
    expect(motion).not.toMatch(/(?:width|height|margin|padding|position|transform):/);
    expect(read("./simple-todo-task-list.tsx")).toContain('data-lifeos-task-row="true"');
  });

  it("keeps Settings routine feedback fast, content-scoped and reduced-motion-safe", () => {
    const css = read("../app/lifeos.css");
    const start = css.indexOf("/* Settings routine activation and action feedback stays within content controls. */");
    const end = css.indexOf(".routine-management_activeToggle {", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const motion = css.slice(start, end);
    expect(motion).toContain(".settings-workspace_view .routine-management_routineActions button:active");
    expect(motion).toContain("background-color: color-mix(in srgb, var(--ink) 6%, transparent);");
    expect(motion).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toContain("transition: opacity 140ms ease-out;");
    expect(motion).toContain("transition: background-color 140ms ease-out, border-color 140ms ease-out, color 140ms ease-out;");
    expect(motion).toContain("transition: background-color 120ms ease-out, border-color 120ms ease-out, color 120ms ease-out;");
    expect(motion).not.toMatch(/mobile-nav|navigation-simple|sidebar|bottomTabs|bottom-tabs/);
    expect(motion).not.toMatch(/(?:width|height|margin|padding|position|transform):/);
  });

  it("limits Settings appearance choice motion to users who allow it", () => {
    const css = read("../app/lifeos.css");
    const sectionStart = css.indexOf("/* ===== appearance-preference component layout and states ===== */");
    const motionStart = css.indexOf("/* Appearance choice feedback stays local; reduced-motion selections are immediate. */", sectionStart);
    const motionEnd = css.indexOf(".appearance-preference_icon {", motionStart);
    expect(sectionStart).toBeGreaterThanOrEqual(0);
    expect(motionStart).toBeGreaterThan(sectionStart);
    expect(motionEnd).toBeGreaterThan(motionStart);
    const idle = css.slice(sectionStart, motionStart);
    const motion = css.slice(motionStart, motionEnd);
    expect(idle).not.toMatch(/transition:|transform:/);
    expect(motion).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toContain("transition: background-color 120ms ease-out, color 120ms ease-out, box-shadow 120ms ease-out, transform 100ms ease-out;");
    expect(motion).toContain(".appearance-preference_grid button:active");
    expect(motion).toContain("transform: scale(.98);");
    expect(motion).not.toMatch(/mobile-nav|navigation-simple|sidebar|bottomTabs|bottom-tabs/);
    expect(motion).not.toMatch(/(?:width|height|margin|padding|position):/);
  });

  it("keeps Calendar/Upcoming switch feedback fast, local and reduced-motion-safe", () => {
    const css = read("../app/lifeos.css");
    const start = css.indexOf("/* Calendar/Upcoming content switch feedback; never target the primary navigation dock. */");
    const end = css.indexOf("@media (max-width: 720px), (max-width: 1024px) and (max-height: 500px) and (orientation: landscape) {", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const motion = css.slice(start, end);
    expect(motion).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toContain(".calendar-kind-switcher_switcher button {");
    expect(motion).toContain("transition: background-color 140ms ease-out, color 140ms ease-out, box-shadow 140ms ease-out, opacity 100ms ease-out;");
    expect(motion).toContain(".calendar-kind-switcher_switcher button:active");
    expect(motion).toContain("opacity: .86;");
    expect(motion).toContain("@media (prefers-reduced-motion: reduce)");
    expect(motion).toContain("transition: none;");
    expect(motion).not.toMatch(/mobile-nav|navigation-simple|sidebar|bottomTabs|bottom-tabs/);
    expect(motion).not.toMatch(/(?:width|height|margin|padding|position|transform):/);
    const switcher = read("./calendar-kind-switcher.tsx");
    expect(switcher).toContain('aria-current={activeView === "week" ? "page" : undefined}');
    expect(switcher).toContain('aria-current={activeView === "upcoming" ? "page" : undefined}');
  });

  it("keeps Calendar, Gym and Settings on shared theme-aware presentation tokens", () => {
    const css = read("../app/lifeos.css");
    const gym = read("./gym-surface.tsx");
    expect(css).toContain("--lifeos-panel-border: var(--line);");
    expect(css).toContain("--lifeos-panel-background: var(--surface);");
    expect(css).toContain("--lifeos-panel-raised: var(--surface-raised);");
    expect(css).toContain("--lifeos-panel-radius: 12px;");
    expect(css).toContain("--gym-surface: var(--lifeos-panel-raised);");
    expect(css).toContain(".week-view_calendarShell {");
    expect(css).toContain(".settings-workspace_sectionNav {");
    expect(gym).toContain('className="lifeos-page-title"');
  });

  it("uses shared panel and action primitives across features", () => {
    const css = read("../app/lifeos.css");
    const roommates = read("./roommates-view.tsx");
    const calendarFeeds = read("./calendar-feed-settings.tsx");
    expect(css).toContain(".lifeos-panel,");
    expect(css).toContain(".lifeos-action {");
    expect(css).toContain(".lifeos-field {");
    expect(css).toContain(".lifeos-field:focus-visible");
    expect(roommates).toContain("lifeos-panel");
    expect(roommates).toContain("lifeos-action");
    expect(calendarFeeds).toContain("lifeos-panel");
    expect(calendarFeeds).toContain("lifeos-action");
    expect(calendarFeeds).toContain('className="lifeos-field"');
    expect(roommates).toContain('className="lifeos-field"');
    expect(css).not.toContain("Existing component styles continue");
  });

  it("shares title styling across headed destinations without repeating UTD's global destination label", () => {
    for (const component of [
      "roommates-view",
      "simple-todo-view",
      "upcoming-calendar-view",
      "settings-view",
      "lifeos-more-view",
      "week-view-toolbar",
    ]) {
      expect(read(`./${component}.tsx`)).toContain('className="lifeos-page-title"');
    }
    expect(read("./utd-hub.tsx")).not.toContain('className="lifeos-page-title"');
  });

  it("keeps shared segmented navigation and a single Calendar route switch", () => {
    expect(read("./roommates-view.tsx")).not.toContain("lifeos-segmented");
    expect(read("./utd-hub.tsx")).not.toContain("lifeos-segmented");
    expect(read("./navigation.tsx")).toContain('onUtdShortcut(section ?? "dining")');
    expect(read("./calendar-kind-switcher.tsx")).toContain('aria-label="Calendar sections"');
    expect(read("./upcoming-calendar-view.tsx")).toContain("lifeos-calendar-display-options");
    expect(read("./week-view-toolbar.tsx")).toContain("lifeos-calendar-display-options");
  });
});
