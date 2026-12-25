/**
 * The first thing the demo's page runs (app/get/demo). The frame has no origin, so the browser gives it no
 * storage at all and no way to reach Pod's: the app gets one in memory instead, gone with the page.
 * It is copied into the page as text, so it uses nothing from outside itself.
 */
export function bootDemo(): void {
  if (window.top === window) { window.location.replace("/get"); return; }
  const memory = () => {
    const items = new Map<string, string>();
    return {
      get length() { return items.size; },
      key: (index: number) => [...items.keys()][index] ?? null,
      getItem: (key: string) => items.get(String(key)) ?? null,
      setItem: (key: string, value: string) => {
        items.set(String(key), String(value));
        window.dispatchEvent(new CustomEvent("pod-demo:write", { detail: { key: String(key), value: String(value) } }));
      },
      removeItem: (key: string) => { items.delete(String(key)); },
      clear: () => items.clear(),
    };
  };
  const give = (owner: object, name: string, descriptor: PropertyDescriptor) => Object.defineProperty(owner, name, { configurable: true, ...descriptor });
  give(window, "localStorage", { value: memory() });
  give(window, "sessionStorage", { value: memory() });
  give(document, "cookie", { get: () => "", set: () => undefined });
  give(navigator, "serviceWorker", { value: undefined });
  // The browser's Back button leaves the website; it doesn't walk through the demo's tabs.
  history.pushState = (state, unused, url) => history.replaceState(state, unused, url);
  const root = document.documentElement;
  root.dataset.lifeosProfile = "josh";
  root.dataset.lifeosMobileBrowser = "false";
  try {
    const { look, theme, appearance } = JSON.parse(window.name) as { look: Record<string, string>; theme: string; appearance: string };
    root.dataset.lifeosTheme = theme;
    root.dataset.lifeosAppearance = appearance;
    root.style.colorScheme = theme;
    root.dataset.lifeosAccent = look.accent;
    root.dataset.lifeosLettering = look.lettering;
    root.dataset.lifeosCorners = look.corners;
    root.dataset.lifeosMotion = look.motion;
  } catch { /* Opens in Pod's own look. */ }
}
