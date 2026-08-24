import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function readServiceWorker(): string {
  return readFileSync(fileURLToPath(new URL("../../../public/sw.js", import.meta.url)), "utf8");
}

describe("service worker notification click target", () => {
  it("keeps fallback notification navigation same-origin and resilient to malformed URLs", () => {
    const worker = readServiceWorker();

    expect(worker).toContain("function notificationTarget(value)");
    expect(worker).toContain("target.origin === self.location.origin");
    expect(worker).toContain("catch {");
    expect(worker).toContain(": notificationTarget(data.url);");
    expect(worker).not.toContain(': new URL(data.url || "/", self.location.origin).href;');
  });
});
