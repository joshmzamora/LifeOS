import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readSource } from "@/test/read-source";
import { VIBES } from "../preferences/vibes";
import { lookOfIcon } from "./first-launch";
import { ICON_KEY } from "./front-door-keys";
import { installMetadata, manifestFor } from "./manifest";
import { ICON_COLORS, ICON_COLOR_IDS, ICON_IDS, parseIcon } from "./mark";

const publicFile = (path: string) => existsSync(new URL(`../../../public${path}`, import.meta.url));

describe("Home Screen icons", () => {
  it("has one color per vibe, the same in the files and on screen", () => {
    expect(ICON_COLOR_IDS).toEqual(VIBES.map(({ id }) => id));
    const css = readSource(import.meta.url, "../../app/lifeos.css");
    for (const color of ICON_COLOR_IDS) {
      const rule = css.split("\n").find((line) => line.includes(`[data-icon="${color}"]`) && line.includes("--brand-ground"))!;
      for (const [part, value] of Object.entries(ICON_COLORS[color])) expect(rule).toContain(`--brand-${part}: ${value === "#ffffff" ? "#fff" : value};`);
    }
  });

  it("gives every icon its own page, with files that exist", () => {
    expect(ICON_IDS).toHaveLength(18);
    for (const id of ICON_IDS) {
      const look = parseIcon(id)!;
      const { icons, appleWebApp, manifest } = installMetadata(look);
      expect(manifest).toBe(id === "pod-word" ? "/manifest.webmanifest" : `/get/${id}/app.webmanifest`);
      for (const { url } of [...icons.apple, ...icons.icon, ...appleWebApp.startupImage]) expect(publicFile(url), url).toBe(true);
      const { start_url, id: identity, icons: files } = manifestFor(look);
      expect(identity).toBe(start_url);
      expect(manifestFor(look).shortcuts?.map(item => item.url)).toEqual(["/?view=utd#gym", "/?view=utd#dining", "/?view=upcoming"]);
      expect(start_url).toBe(id === "pod-word" ? "/" : `/?icon=${id}`);
      for (const { src } of files!) expect(publicFile(src), src).toBe(true);
    }
    expect([parseIcon("evil-word"), parseIcon("pod-word-x"), parseIcon(null)]).toEqual([null, null, null]);
  });
});

describe("the first launch", () => {
  const storage = (values: Record<string, string>) => ({ getItem: (key: string) => values[key] ?? null, setItem: (key: string, value: string) => { values[key] = value; } });

  it("wears the vibe of its icon, but never replaces a look someone has", () => {
    expect(lookOfIcon(storage({ [ICON_KEY]: "varsity-ring" }), storage({}))).toMatchObject({ accent: "blue", corners: "sharp" });
    expect(lookOfIcon(storage({ [ICON_KEY]: "varsity-ring" }), storage({ "lifeos.preferences": JSON.stringify({ accent: "pink", lettering: "round" }) }))).toBeNull();
    expect(lookOfIcon(storage({}), storage({}))).toBeNull();
  });
});
