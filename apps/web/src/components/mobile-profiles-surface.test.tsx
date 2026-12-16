/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { MobileProfilesSurface } from "./mobile-profiles-surface";

it("keeps Shift+Tab inside Profiles after a click on its heading", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<MobileProfilesSurface />));
    await act(async () => { window.dispatchEvent(new Event("lifeos:open-profiles")); });
    const surface = host.querySelector<HTMLElement>('[role="dialog"]')!;
    // A click on anything that can't take focus moves it to the sheet itself.
    surface.focus();
    const tab = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    surface.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement?.textContent).toBe("System");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
