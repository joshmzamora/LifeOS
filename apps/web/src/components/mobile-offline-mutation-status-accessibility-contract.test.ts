import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile offline mutation status presentation", () => {
  it("keeps retry and discard actions at the mobile touch-target floor", () => {
    const css = read("./offline-mutation-status.module.css");
    const mobileRules = css.slice(css.indexOf("@media (max-width: 720px)"));

    expect(mobileRules).toContain(".actions button {");
    expect(mobileRules).toContain("min-height: 44px;");
    expect(mobileRules).not.toContain("min-height: 32px;");
  });
});
