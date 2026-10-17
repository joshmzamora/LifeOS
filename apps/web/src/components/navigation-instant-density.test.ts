import { describe, expect, it } from "vitest";
import { readSource } from "@/test/read-source";

describe("instant navigation and compact shared layout", () => {
  it("restores view scroll positions without smooth animated transitions", () => {
    const hook = readSource(import.meta.url, "../lib/hooks/use-app-navigation.ts");
    const mobile = readSource(import.meta.url, "../app/styles/mobile.css");
    expect(hook).toContain('behavior: "instant" as ScrollBehavior');
    expect(mobile).toContain("scroll-behavior: auto;");
    expect(mobile).not.toContain("html {\n    scroll-behavior: smooth;");
  });
  it("prepares retained view trees incrementally and keeps navigation responsive", () => {
    const app = readSource(import.meta.url, "./lifeos-app.tsx");
    expect(app).toContain("startTransition(() => setVisited");
    expect(app).toContain("window.requestIdleCallback");
    expect(app).not.toContain("if (navigationReady && !visited.has(activeView)) setVisited");
  });
});
