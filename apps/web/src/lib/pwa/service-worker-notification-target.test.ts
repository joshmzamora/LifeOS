import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

function readServiceWorker(): string {
  return readSource(import.meta.url, "../../../public/sw.js");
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
