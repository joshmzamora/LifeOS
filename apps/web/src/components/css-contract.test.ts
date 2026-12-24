import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * One stylesheet, one set of tokens. These checks hold the system together
 * without pinning the value of any single control, so a redesign means editing
 * tokens, not tests. What screens look like and do is covered by e2e/.
 */
const sourceDirectory = fileURLToPath(new URL("../", import.meta.url));
const css = readFileSync(new URL("../app/lifeos.css", import.meta.url), "utf8")
  .replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "");

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

interface Rule { selector: string; media: string; declarations: Array<[string, string]> }

/** Enough of a parser for this file: flat rules, optionally inside one at-rule. */
function parse(source: string): Rule[] {
  const rules: Rule[] = [];
  let media = "";
  let prelude = "";
  let quote = "";
  for (const char of source) {
    if (quote) { if (char === quote) quote = ""; prelude += char; continue; }
    if (char === '"') { quote = char; prelude += char; continue; }
    if (char === "{") {
      const head = prelude.trim();
      if (head.startsWith("@")) media = head;
      else rules.push({ selector: head.replace(/\s+/g, " "), media, declarations: [] });
      prelude = head.startsWith("@") ? "" : "\u0000";
    } else if (char === "}") {
      if (prelude.startsWith("\u0000")) {
        rules[rules.length - 1].declarations = prelude.slice(1).split(/;(?![^"]*"\))/).map((part) => part.trim()).filter(Boolean)
          .map((part) => [part.slice(0, part.indexOf(":")).trim(), part.slice(part.indexOf(":") + 1).trim()]);
      } else media = "";
      prelude = "";
    } else prelude += char;
  }
  return rules;
}

const rules = parse(css);
const isTokenRule = (rule: Rule) => rule.declarations.length > 0 && rule.declarations.every(([property]) => property.startsWith("--") || property === "color-scheme");
const used = rules.filter((rule) => !isTokenRule(rule) && !rule.media.startsWith("@keyframes"))
  .flatMap((rule) => rule.declarations.map(([property, value]) => ({ where: `${rule.selector} { ${property}: ${value} }`, property, value })));

describe("LifeOS stylesheet", () => {
  it("is the only stylesheet, imported once", () => {
    const files = filesUnder(sourceDirectory);
    const name = (path: string) => relative(sourceDirectory, path).replaceAll("\\", "/");
    expect(files.filter((path) => path.endsWith(".css")).map(name)).toEqual(["app/lifeos.css"]);
    expect(css).not.toContain("@import");
    const imports = files.filter((path) => /\.tsx?$/.test(path)).flatMap((path) =>
      [...readFileSync(path, "utf8").matchAll(/^\s*import\s+(?:[^\n]*?\s+from\s+)?["']([^"']+\.css)["'];?/gm)].map((match) => `${name(path)}:${match[1]}`));
    expect(imports).toEqual(["app/layout.tsx:./lifeos.css"]);
  });

  it("parses into rules, so the checks below are not vacuous", () => {
    expect(used.length).toBeGreaterThan(800);
  });

  it("takes every color from a token", () => {
    // White and black masks, and the white switch knob, are the same in both themes.
    const literal = used.filter(({ property, value }) => !property.startsWith("mask") && /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i.test(value));
    expect(literal.map(({ where }) => where).filter((where) => !where.startsWith(".gym-surface_switch > i")
      // Mixed on the element, so its hue can move on its own.
      && !where.includes("--glow-color")
      // Each vibe shows its own colors, whatever is chosen now.
      && !where.startsWith(".settings-vibes"))).toEqual([]);
  });

  it("takes every radius from a token", () => {
    const literal = used.filter(({ property, value }) => /border.*radius/.test(property) && /\d/.test(value.replace(/var\([^)]*\)|\b50%|\b0\b|- 1px/g, "")));
    // App-icon corners follow the icon artwork, not the interface.
    expect(literal.map(({ where }) => where).filter((where) => !where.startsWith(".lifeos-launch-mark"))).toEqual([]);
  });

  it("takes every curve and speed from a token", () => {
    const motion = used.filter(({ property }) => /^(transition|animation)/.test(property) && property !== "animation-name");
    const offSystem = motion.filter(({ value }) => value !== "none" && !/ infinite$/.test(value)
      && (/\d(ms|s)\b/.test(value) || /cubic-bezier|\bease\b|\bease-|\blinear\b/.test(value.replace(/var\([^)]*\)/g, ""))));
    expect(motion.length).toBeGreaterThan(10);
    expect(offSystem.map(({ where }) => where)).toEqual([]);
    // Scripted gestures use the same curve.
    for (const path of ["../lib/pwa/native-app-chrome-runtime.ts", "../lib/pwa/native-app-chrome-gestures.ts", "../lib/pwa/sheet-motion.ts", "../lib/pwa/screen-motion.ts", "../lib/pwa/list-motion.ts", "../lib/pwa/segment-motion.ts", "../lib/pwa/entrance.ts", "../lib/pwa/dock-lens.ts", "../lib/pwa/burst.ts"]) {
      expect(readFileSync(new URL(path, import.meta.url), "utf8")).not.toMatch(/cubic-bezier|ms ease/);
    }
  });

  it("never needs !important, and has one layout breakpoint", () => {
    expect(css).not.toContain("!important");
    const queries = [...css.matchAll(/@media ([^{]+)\{/g)].map((match) => match[1].trim());
    expect(queries.filter((query) => /width|height/.test(query))).toHaveLength(1);
  });

  it("defines every token it uses", () => {
    const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]));
    const runtime = new Set(["--lifeos-visual-viewport-height", "--lifeos-visual-viewport-top", "--lifeos-keyboard-inset"]);
    const missing = [...css.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]).filter((token) => !defined.has(token) && !runtime.has(token));
    expect([...new Set(missing)]).toEqual([]);
  });

  it("styles only classes the app renders", () => {
    const source = filesUnder(sourceDirectory).filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path)).map((path) => readFileSync(path, "utf8")).join("\n");
    const names = new Set(source.match(/[A-Za-z][\w-]*/g));
    const classes = new Set(rules.filter((rule) => !rule.media.startsWith("@keyframes")).flatMap((rule) => [...rule.selector.matchAll(/\.([A-Za-z][\w-]*)/g)].map((match) => match[1])));
    expect([...classes].filter((name) => !names.has(name))).toEqual([]);
  });

  it("keeps hover for devices that hover, and honors reduced motion and transparency", () => {
    expect(rules.filter((rule) => rule.selector.includes(":hover") && rule.media !== "@media (hover: hover)")).toEqual([]);
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[^}]*--t-press: 1ms; --t-state: 1ms; --t-sheet: 1ms;/);
    expect(css).toMatch(/prefers-reduced-transparency: reduce\)[^}]*--blur: none;/);
    // The build adds the -webkit- prefix; a hand-written pair gets collapsed.
    expect(css).not.toContain("-webkit-backdrop-filter");
  });
});
