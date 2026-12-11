import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile navigation safe-area sizing", () => {

  it("does not hide the dock when Gym remains mounted in a hidden Activity", () => {
    const hub = read("./utd-hub.tsx");
    expect(hub).toContain("data-utd-active-section={activeTab}");
  });
});
