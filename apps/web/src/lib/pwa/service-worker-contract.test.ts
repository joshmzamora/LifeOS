import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

function readServiceWorker(): string {
  return readSource(import.meta.url, "../../../public/sw.js");
}

describe("service worker offline fallback", () => {
  it("uses the cached app shell only for navigation requests", () => {
    const source = readServiceWorker();

    expect(source).toContain('if (event.request.mode === "navigate")');
    expect(source).toContain('return (await caches.match("/")) || Response.error();');
    expect(source).toContain("return Response.error();");
    expect(source).not.toContain('return (await caches.match(event.request)) || (await caches.match("/"));');
  });
});
