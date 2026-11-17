import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const stylesheet = () => readSource(import.meta.url, "../app/lifeos.css");

function cssSection(source: string, begin: string, end: string): string {
  const from = source.indexOf(begin);
  const to = source.indexOf(end, from + begin.length);
  expect(from, `Missing CSS section: ${begin}`).toBeGreaterThan(-1);
  expect(to, `Missing end of CSS section: ${end}`).toBeGreaterThan(from);
  return source.slice(from, to);
}

describe("LifeOS responsive layout integrity", () => {
  it("keeps the four-tab iPhone dock readable at 320 and 390px", () => {
    const css = stylesheet();
    const nav = cssSection(css, "/* ===== navigation-simple component", "/* ===== preferences component");
    expect(nav).toContain("@media (max-width: 1024px)");
    expect(nav).toContain("grid-template-columns: repeat(4, minmax(0, 1fr)) !important;");
    expect(nav).toContain("min-height: 55px;");
    expect(nav).toContain("text-overflow: ellipsis;");
    expect(nav).toContain("@media (max-width: 360px)");
    expect(nav).toContain("font-size: 10.5px;");
    expect(nav).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("env(safe-area-inset-bottom)");
    expect(css).toContain("max(var(--m-gutter), env(safe-area-inset-left))");
  });

  it("shares the 721px+ Profiles foundation without duplicating tablet and desktop rules", () => {
    const css = stylesheet();
    const profiles = cssSection(css, "/* ===== mobile-profiles-surface component", "/* ===== navigation-simple component");
    const shared = cssSection(profiles, "@media (min-width: 721px) {", "@media (min-width: 721px) and (max-width: 899px)");
    expect(shared).toContain("position: fixed;");
    expect(shared).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(shared).toContain("font-size: 11px;");
    const tablet = cssSection(profiles, "@media (min-width: 721px) and (max-width: 899px)", "@media (min-width: 900px)");
    const desktop = cssSection(profiles, "@media (min-width: 900px) {", "@media (min-width: 900px) and (max-width: 960px)");
    expect(tablet).toContain("inset: var(--lifeos-mobile-topbar-height");
    expect(desktop).toContain("inset: 0 0 0 248px;");
    expect(tablet).not.toContain("overflow-y: auto;");
    expect(desktop).not.toContain("overflow-y: auto;");
  });

  it("keeps narrow-screen Chores buttons and inputs at the shared 44px touch-target floor", () => {
    const css = stylesheet();
    expect(css).toContain("--lifeos-control-height: 44px;");
    const chores = cssSection(css, "/* ===== chore-board component", "/* ===== confirm-action-sheet component");
    const narrow = cssSection(chores, "@media (max-width: 760px)", "@media (min-width: 1100px)");
    const compact = cssSection(chores, "@media (max-width: 480px)", "@media (pointer: coarse)");
    expect(narrow.match(/min-height: var\(--lifeos-control-height\);/g)?.length).toBeGreaterThanOrEqual(3);
    expect(narrow).not.toContain("min-height: 42px;");
    expect(compact).toContain("min-height: var(--lifeos-control-height);");
  });

  it("keeps persistent mobile Calendar, Roommates, and UTD controls at the 44px floor", () => {
    const css = stylesheet();
    expect(css).toContain('[role="tablist"][aria-label="Calendar type"] button {');
    expect(css).toContain(".lifeos-filters button {");
    expect(css).toContain('[data-roommates-view="true"] [class*="roommates-view_tabs"] button {');
    expect(css).toContain('[data-roommates-view="true"] [class*="chore-board_viewFilters"] button {');
    expect(css).not.toContain("min-height: 32px;\n    padding-inline: 10px;\n    border-radius: 999px;");
    expect(css).not.toContain('[class*="chore-board_viewFilters"] button {\n    min-height: 38px;');
    expect(css).toContain('.unified-campus-view .dhw-period-tabs button { min-height: 44px;');
  });

  it("keeps secondary phone surfaces app-sized instead of PWA-only", () => {
    const css = stylesheet();

    expect(css).toContain(".tracker-app--embedded .tracker-heading-meta button {");
    expect(css).toContain(".tracker-app--embedded .stepper-control button {");
    expect(css).toContain("grid-template-columns: 44px 52px 44px;");
    expect(css).toContain(".tracker-dialog-heading > button {");
    expect(css).toContain(".tracker-dialog-actions button,");
    expect(css).toContain(".upcoming-calendar-view_categoryGrid button {");
    expect(css).toContain(".upcoming-calendar-view_searchBox > button {");
    expect(css).toContain('.unified-campus-view nav[aria-label="UTD quick access"]::-webkit-scrollbar');
    expect(css).toContain('[class*="chore-board_titleButton"] {\n    min-height: 44px;');
  });

  it("uses one compact, readable phone hierarchy across Calendar, To Do, UTD, More and Settings", () => {
    const mobile = readSource(import.meta.url, "../app/styles/mobile.css");
    const product = readSource(import.meta.url, "../app/styles/product.css");

    expect(mobile).toContain("--m-gutter: 12px;");
    expect(mobile).toContain("--lifeos-page-title-size: 25px;");
    expect(mobile).toContain("margin: 0 0 6px !important;");
    expect(mobile).toContain("font-size: 25px !important;");
    expect(mobile).toContain(".unified-campus-view .utd-campus-section-heading h2 {");
    expect(mobile).toContain("font-size: 18px;");
    expect(mobile).toContain("min-height: 48px;\n    grid-template-columns: 28px minmax(0, 1fr) 20px;");

    expect(product).toContain(".simple-todo-view_view .todo-mobile-menu button {");
    expect(product).toContain("min-height: 44px;");
    expect(product).toContain(".simple-todo-view_view .simple-todo-view_tasksDocument { gap: 0; padding: 2px 0 4px; }");
    expect(product).toContain(".upcoming-calendar-view_topbar { gap: 8px; padding-bottom: 6px; }");
    expect(product).toContain(".upcoming-calendar-view_viewNav { margin-top: 8px; }");
    expect(product).toContain(".settings-workspace_subsectionDivider { margin-block: 12px; }");
    expect(product).toContain(".upcoming-calendar-view_weekNav button {\n    min-height: 44px;");

    // Density must come from content spacing, never shrinking the mobile dock.
    const nav = readSource(import.meta.url, "./navigation.tsx");
    expect(nav).toContain('onPointerUp={onPointerUp}');
    expect(mobile).toContain("--m-nav: 70px;");
    expect(mobile).toContain("grid-template-rows: 11px 27px 4px !important;");
    expect(mobile).toContain("grid-template-columns: 78px minmax(0, 1fr)");
    expect(product).toContain("padding: 2px 0 4px;");
  });

  it("uses one vibrant destination palette and signature on desktop and mobile without altering the dock", () => {
    const foundation = readSource(import.meta.url, "../app/styles/foundation.css");
    const mobile = readSource(import.meta.url, "../app/styles/mobile.css");
    const desktop = readSource(import.meta.url, "../app/styles/desktop.css");
    const components = readSource(import.meta.url, "../app/styles/components.css");
    const product = readSource(import.meta.url, "../app/styles/product.css");
    const glass = readSource(import.meta.url, "../app/styles/glass.css");
    const mobileContent = mobile.slice(mobile.indexOf("/* Phone content accents:"), mobile.indexOf("/* Keep press animations on lightweight controls."));

    expect(foundation).toContain("--lifeos-accent-calendar: #93c5fd;");
    expect(foundation).toContain("--lifeos-accent-calendar: #1d4ed8;");
    expect(foundation).toContain("--lifeos-accent-todo: #0f766e;");
    expect(foundation).toContain("--lifeos-accent-campus: #92400e;");
    expect(foundation).toContain("--lifeos-accent-more: #6d28d9;");
    expect(foundation).toContain('--lifeos-content-accent: var(--lifeos-accent-campus);');
    expect(mobileContent).toContain("--lifeos-mobile-calendar: var(--lifeos-accent-calendar);");
    expect(mobileContent).toContain("--lifeos-mobile-content-accent: var(--lifeos-content-accent);");
    // Phone mastheads and list-picker selection moved to the Liquid Glass layer.
    expect(mobileContent).not.toContain("/* Content masthead:");
    expect(glass).toContain(".todo-mobile-menu button[data-active=\"true\"]");
    expect(glass).toContain("--lifeos-page-title-size: 34px;");
    expect(mobileContent).not.toContain(".mobile-nav-wrap");
    expect(components).toContain(".lifeos-page-title::before");
    expect(components).toContain(".unified-more-list > button > svg:first-child");
    expect(desktop).toContain("conic-gradient(from 0deg,");
    expect(desktop).toContain("border-inline-start: 4px solid var(--lifeos-content-accent)");
    expect(desktop).toContain("--lifeos-sidebar-target: var(--lifeos-accent-todo)");
    expect(desktop).toContain('html[data-lifeos-desktop-web="true"] body .app-shell .sidebar .nav-item[data-active="true"]');
    expect(product).toContain("background: #1d4ed8;");
    expect(product).toContain("background: #93c5fd;");
  });

  it("uses opaque phone content controls and a circular Calendar create action without changing the dock", () => {
    const mobile = readSource(import.meta.url, "../app/styles/mobile.css");
    const components = readSource(import.meta.url, "../app/styles/components.css");
    const product = readSource(import.meta.url, "../app/styles/product.css");
    const segment = mobile.slice(mobile.indexOf("/* Opaque content segments"), mobile.indexOf("/* Small utility actions"));
    const create = product.slice(product.indexOf("html body .app-shell .mobile-quick-add {"), product.indexOf("html body .app-shell:has(> .sheet-backdrop) .mobile-quick-add"));
    expect(segment).toContain("background: var(--surface-muted) !important;");
    expect(segment).toContain("backdrop-filter: none;");
    expect(segment).not.toContain("blur(20px)");
    expect(segment).not.toContain(".mobile-nav-wrap");
    expect(components).toContain(".calendar-kind-switcher_switcher {\n    width: 100%;\n    border-color: var(--line);");
    expect(product).toContain(".settings-workspace_sectionNav { background: var(--surface-muted);");
    expect(create).toContain("border-radius: 50%;");
    expect(create).toContain(".mobile-quick-add:focus-visible");
    expect(create).not.toContain(".mobile-nav-wrap");
    expect(create).not.toContain(".navigation-simple_");
  });

  it("keeps Calendar creation singular on phones", () => {
    const css = stylesheet();
    expect(css).toContain('[data-week-calendar="true"] .week-controls {\n    display: none !important;');
    // A more specific phone rule once re-displayed the header Today/+ controls.
    expect(css).not.toMatch(/\[data-outlook-calendar="true"\] \.week-controls\s*\{[^}]*display:\s*inline-flex/);
    expect(css).toContain(".mobile-quick-add {");
    expect(css).toContain("width: 54px;");
    expect(css).toContain("height: 54px;");
  });

  it("targets Month cells and items by exact class instead of colliding substrings", () => {
    const css = stylesheet();
    // [class*="monthDay"] also matches monthDayNumber and [class*="monthItem"] matches the
    // monthItems container, which stretched the selected day and painted empty-day chips.
    expect(css).not.toContain('[class*="monthDay"]');
    expect(css).not.toContain('[class*="monthItem"]');
    expect(css).toContain(".week-view_monthDay[data-selected=\"true\"]");
  });

  it("keeps phone text at a readable floor and routine rows compact", () => {
    const mobile = readSource(import.meta.url, "../app/styles/mobile.css");
    const product = readSource(import.meta.url, "../app/styles/product.css");
    const settings = readSource(import.meta.url, "./settings-view.tsx");
    // Calendar weekday letters, hour rail and next-up labels used 9-9.5px on phones.
    expect(mobile).not.toMatch(/font-size:\s*[5-9](\.\d+)?px/);
    expect(product).toContain("/* Phone readability floor");
    // Three labelled buttons per routine became three 44px icon actions with hidden labels.
    expect(settings.match(/className=\{styles\.actionLabel\}/g)).toHaveLength(3);
  });

  it("leaves backdrop-filter prefixing to the CSS build", () => {
    // Lightning CSS collapses `backdrop-filter` followed by a hand-written `-webkit-backdrop-filter`
    // into the prefixed form only, so Chrome and Android lost every blur and the dock let text show through.
    const css = stylesheet().replace(/@supports[^{]*\{/g, "");
    expect(css).not.toMatch(/-webkit-backdrop-filter\s*:/);
    expect(css).toMatch(/\.mobile-nav-wrap \{[^}]*backdrop-filter: blur\(32px\)/);
  });

  it("animates native modal entry without movement and honors reduced motion", () => {
    const css = stylesheet();
    const modal = cssSection(css, "/* Native modal entry uses opacity only", "/* Section changes reveal retained content directly");
    expect(modal).toContain("dialog.lifeos-modal-sheet[open] { animation: lifeos-modal-enter 160ms ease-out both;");
    expect(modal).toContain(".lifeos-modal-sheet::backdrop { background: rgb(0 0 0 / .35); animation: lifeos-modal-backdrop-enter 160ms ease-out both;");
    expect(modal).toContain("@media (prefers-reduced-motion: reduce)");
    expect(modal).toContain("body dialog.lifeos-modal-sheet[open], .lifeos-modal-sheet::backdrop { animation: none; }");
    expect(modal).not.toContain("translate");
    expect(modal).not.toContain("scale(");
    expect(modal).not.toContain(".mobile-nav-wrap");
  });

  it("keeps Upcoming usable on narrow phones without expensive page-wide animation", () => {
    const css = stylesheet();
    expect(css).toContain("grid-template-columns: minmax(0, 1fr) auto;");
    expect(css).toContain(".upcoming-calendar-view_headingRow > div:first-child { min-width: 0; }");
    expect(css).toContain(".upcoming-calendar-view_commandBar { grid-template-columns: minmax(0, 1fr) 44px 44px; margin-top: 6px; }");
    expect(css).not.toContain("@keyframes lifeos-mobile-view-appear");
    const upcoming = readSource(import.meta.url, "./upcoming-calendar-view.tsx");
    expect(upcoming).toContain('className="upcoming-free-label"');
    expect(upcoming).toContain('className="upcoming-filter-label"');
    expect(css).toContain(".upcoming-calendar-view_searchBox { min-width: 0; grid-column: auto; min-height: 44px; }");
    expect(css).toContain("@keyframes lifeos-upcoming-filter-enter");
    const mobileCss = readSource(import.meta.url, "../app/styles/mobile.css");
    const motion = mobileCss.slice(mobileCss.indexOf("/* Keep press animations on lightweight controls."));
    expect(motion).not.toContain(".mobile-nav-wrap");
    expect(motion).not.toContain(".workspace > :is(.view");
    expect(motion).toContain("transition: transform 110ms ease-out");
    expect(motion).toContain("prefers-reduced-motion: no-preference");
  });

  it("keeps desktop Upcoming event-first instead of a four-metric dashboard", () => {
    const product = readSource(import.meta.url, "../app/styles/product.css");
    const upcoming = readSource(import.meta.url, "./upcoming-for-you.tsx");
    const calendar = readSource(import.meta.url, "./upcoming-calendar-view.tsx");

    expect(upcoming).toContain('aria-label="Upcoming schedule fit"');
    expect(upcoming).not.toContain("filteredCount");
    expect(upcoming).toContain('data-desktop-expanded={showAllRecommendations}');
    expect(upcoming).toContain('className="upcoming-desktop-show-more"');
    expect(upcoming).toContain("Show ${recommendations.length - 4} more recommendations");
    expect(upcoming).toContain('onClick={onOpenAgenda}>All events</button>');
    expect(calendar).not.toContain("filteredCount={filtered.length}");
    expect(product).toContain('.upcoming-calendar-view_recommendationGrid[data-desktop-expanded="false"] > button:nth-child(n + 5)');
    expect(product).toContain(".upcoming-calendar-view_compactList > button:nth-child(n + 6)");
    expect(product).toContain(".upcoming-desktop-show-more:hover");
    expect(product).not.toContain(".upcoming-calendar-view_summaryStrip > div:nth-child(2)");
  });

  it("previews Upcoming briefly and keeps full events accessible on phones", () => {
    const css = stylesheet();
    const upcoming = readSource(import.meta.url, "./upcoming-for-you.tsx");
    const todo = readSource(import.meta.url, "./simple-todo-view.tsx");
    expect(css).toContain('.upcoming-calendar-view_recommendationGrid[data-mobile-expanded="false"] > button:nth-child(n + 4)');
    expect(css).toContain(".upcoming-calendar-view_compactList > button:nth-child(n + 6)");
    expect(css).toContain(".upcoming-mobile-show-more { display: none; }");
    expect(upcoming).toContain("Show ${recommendations.length - 3} more recommendations");
    expect(upcoming).toContain('aria-expanded={showAllRecommendations}');
    expect(upcoming).toContain('onClick={onOpenAgenda}>All events</button>');
    expect(todo).not.toContain(" · {count}");
  });
  it("uses the flat To Do picker in short iPhone landscape as well as portrait", () => {
    const product = readSource(import.meta.url, "../app/styles/product.css");
    const mobile = readSource(import.meta.url, "../app/styles/mobile.css");
    expect(product).toContain("@media (max-width: 720px), (max-width: 1024px) and (max-height: 500px) and (orientation: landscape) {\n  .simple-todo-view_view .todo-mobile-menu");
    expect(mobile).toContain("@media (max-width: 720px), (max-width: 1024px) and (max-height: 500px) and (orientation: landscape)");
  });

  it("preserves tablet, desktop, and accessibility presentation owners", () => {
    const css = stylesheet();
    expect(css).toContain("@media (min-width: 900px)");
    expect(css).toContain('html[data-lifeos-desktop-web="true"] .sidebar');
    expect(css).toContain(".settings-workspace_settingsGrid");
    expect(css).toContain(".week-view_calendarShell");
    expect(css).toContain(".gym-surface_shell");
    expect(css).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(css).toContain(".lifeos-field:focus-visible");
    expect(css).not.toContain(":global(");
  });
  it("keeps centered desktop layouts while sourcing destination colors from shared tokens", () => {
    const desktop = readSource(import.meta.url, "../app/styles/desktop.css");
    const foundation = readSource(import.meta.url, "../app/styles/foundation.css");

    expect(foundation).toContain('.app-shell[data-active-view="todo"]');
    expect(foundation).toContain("--lifeos-accent-todo: #0f766e;");
    expect(desktop).toContain("--lifeos-desktop-view-accent: var(--lifeos-content-accent);");
    expect(desktop).toContain("--lifeos-sidebar-target: var(--lifeos-accent-more);");
    expect(desktop).toContain(".app-shell .workspace > :is(.view, .error-banner, .connection-banner)");
    expect(desktop).toContain("grid-template-columns: minmax(0, 1.25fr) minmax(400px, .95fr);");
    expect(desktop).toContain("min-height: 76px;");
    expect(desktop).not.toContain(".mobile-nav-wrap");
  });

});
