import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MobileInstallGate } from "./ios-install-prompt";

describe("mobile installation gate", () => {
  it("renders installation-only guidance without a browser bypass", () => {
    const html = renderToStaticMarkup(createElement(MobileInstallGate));

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain("Install LifeOS");
    expect(html).toContain("Add it to your device");
    expect(html).toContain("Install app or Add to Home Screen");
    expect(html).not.toContain("Use in Safari");
    expect(html).not.toContain("Continue in browser");
  });
});
