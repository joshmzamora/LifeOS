import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

describe("service worker without notifications", () => {
  it("has no push delivery or notification display code", () => {
    const worker = readSource(import.meta.url, "../../../public/sw.js");
    expect(worker).not.toContain("showNotification(");
    expect(worker).not.toContain('addEventListener("push",');
    expect(worker).toContain("pushManager?.getSubscription()");
    expect(worker).toContain('url.pathname.startsWith("/_next/static/")');
  });
});
