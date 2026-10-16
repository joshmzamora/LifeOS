// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MobileInstallGate } from "./ios-install-prompt";

vi.mock("@/lib/pwa/ios-install", () => ({ isAppleMobileDevice: () => true }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("optional mobile installation help", () => {
  it("leaves Safari usable and opens and closes help only on request", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(MobileInstallGate)));
      expect(host.querySelector("dialog")?.open).toBe(false);
      await act(async () => window.dispatchEvent(new Event("lifeos:open-install")));
      expect(host.querySelector("dialog")?.open).toBe(true);
      expect(host.querySelectorAll("li")).toHaveLength(3);
      expect(host.textContent).toContain("keep using LifeOS in your browser");
      await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Done")!.click());
      expect(host.querySelector("dialog")?.open).toBe(false);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
