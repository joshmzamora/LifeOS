import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile profiles accessibility", () => {
  it("uses the shared title typography across phone, tablet, and desktop", () => {
    const component = read("./mobile-profiles-surface.tsx");
    const css = read("../app/lifeos.css");
    const profilesCss = css.slice(css.indexOf("/* ===== mobile-profiles-surface component"), css.indexOf("/* ===== navigation-simple component"));
    expect(component).toContain('<h1 className="lifeos-page-title">Profiles</h1>');
    expect(css).toContain(".app-shell .lifeos-page-title {");
    expect(profilesCss).not.toContain(".mobile-profiles-surface_header h1 {");
  });

  it("keeps calendar subscription actions touch-safe on phones", () => {
    const css = read("../app/lifeos.css");
    const sectionStart = css.indexOf("/* ===== mobile-profiles-surface component");
    const sectionEnd = css.indexOf("/* ===== navigation-simple component", sectionStart);
    const profilesCss = css.slice(sectionStart, sectionEnd);
    const phoneMedia = profilesCss.indexOf("@media (max-width: 720px)");
    const actionRule = profilesCss.indexOf(".mobile-profiles-surface_subscriptionActions button {", phoneMedia);

    expect(sectionStart).toBeGreaterThan(-1);
    expect(sectionEnd).toBeGreaterThan(sectionStart);
    expect(phoneMedia).toBeGreaterThan(-1);
    expect(actionRule).toBeGreaterThan(phoneMedia);
    expect(profilesCss.slice(actionRule, actionRule + 180)).toContain("min-height: 44px;");
    expect(profilesCss.slice(actionRule, actionRule + 180)).not.toContain("min-height: 42px;");
  });
});
