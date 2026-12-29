import { expect, openDockTab, savePreferences, test } from "./fixtures";

// Behaviour that makes the installed iPhone app feel like an app, not a page.
test.describe("iPhone app feel", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    });
  });

  test("center swipes follow the dock and ignore diagonal drags and controls", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const swipe = (selector: string, dx: number, dy = 0) => page.locator(selector).first().evaluate((target, [x, y]) => {
      const send = (type: string, point: { clientX: number; clientY: number }) => {
        const event = new Event(type, { bubbles: true });
        Object.defineProperties(event, {
          touches: { value: type === "touchstart" ? [point] : [] },
          changedTouches: { value: [point] },
        });
        target.dispatchEvent(event);
      };
      send("touchstart", { clientX: 180, clientY: 210 });
      send("touchend", { clientX: 180 + x, clientY: 210 + y });
    }, [dx, dy]);
    const heading = (name: string) => page.getByRole("heading", { name, level: 1 });
    await expect(heading("Events")).toBeVisible();
    await swipe(".workspace", -120, 130);
    await swipe(".event-search-toggle", -120);
    await expect(heading("Events")).toBeVisible();
    await swipe(".workspace", -120);
    await expect(heading("Gym")).toBeVisible();
    await swipe(".workspace", 120);
    await expect(heading("Events")).toBeVisible();
  });

  test("long-press doesn't select controls, but typed text stays selectable", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Search events" }).click();
    const userSelect = (selector: string) => page.locator(selector).first().evaluate((element) => getComputedStyle(element).webkitUserSelect);
    expect(await userSelect(".mobile-nav-wrap button")).toBe("none");
    expect(await userSelect(".workspace h1")).toBe("none");
    expect(await userSelect('.workspace input[type="search"]')).toBe("text");
  });

  test("tapping the tab you're on scrolls back to the top", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await openDockTab(page, "Chores");
    // Open both roommates so the screen is taller than the phone.
    const roommates = page.locator(".simple-person > summary");
    await expect(roommates.first()).toBeVisible();
    for (const roommate of await roommates.all()) await roommate.click();
    const workspace = page.locator(".workspace");
    await workspace.evaluate((element) => element.scrollTo(0, 600));
    await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await page.locator(".mobile-nav-wrap").getByRole("button", { name: "Chores", exact: true }).click();
    await expect.poll(() => workspace.evaluate((element) => element.scrollTop)).toBe(0);
  });

  test("Josh, Joel and Arav get the same tabs, and switching keeps the open tab", async ({ page }) => {
    const tabs = () => page.locator(".mobile-nav-wrap button .navigation-simple_label").allTextContents();
    await page.goto("/", { waitUntil: "networkidle" });
    expect(await tabs()).toEqual(["Events", "Gym", "Chores", "Dining", "Tide"]);
    await openDockTab(page, "Gym");
    for (const name of ["Joel", "Arav"]) {
      await page.locator(".profile-corner").getByRole("button").click();
      await page.getByRole("dialog", { name: "Profiles" }).getByRole("button", { name: "Switch" }).click();
      await page.getByRole("dialog", { name: "Who are you?" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
      await expect(page.getByRole("button", { name: `Profile and more, current profile ${name}` })).toBeVisible();
      expect(await tabs()).toEqual(["Events", "Gym", "Chores", "Dining", "Tide"]);
      await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
    }
  });

  test("every tab has the same title, and its content arrives without holding up the tab", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(() => {
      const target = document as Document & { startViewTransition?: unknown };
      target.startViewTransition = () => { throw new Error("Tabs never wait for a page transition"); };
    });
    const looks = new Set<string>();
    for (const tab of ["Gym", "Chores", "Dining", "Events"] as const) {
      await openDockTab(page, tab);
      const title = page.getByRole("heading", { name: tab, level: 1 });
      await expect(title).toBeVisible();
      await expect.poll(() => title.evaluate((element) => {
        for (let node: Element | null = element; node; node = node.parentElement) if (node.getAnimations().some(({ playState }) => playState === "running")) return false;
        return true;
      })).toBe(true);
      looks.add(await title.evaluate((element) => {
        const style = getComputedStyle(element);
        return [style.fontSize, style.fontWeight, style.color, Math.round(element.getBoundingClientRect().left)].join(" ");
      }));
    }
    expect([...looks]).toHaveLength(1);
  });

  test("every iPhone size has a launch image that loads", async ({ page, request }) => {
    await page.goto("/");
    const images = page.locator('link[rel="apple-touch-startup-image"]');
    await expect(images).toHaveCount(11);
    const first = await images.first().getAttribute("href");
    const response = await request.get(first ?? "");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
  });

  test("dock icon feedback replays, cancels on the next tap and respects both motion settings", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator(".lifeos-launch-screen")).toHaveCount(0);
    const dock = page.locator(".mobile-nav-wrap");
    // Inspect immediately, in the tap task, so this works even on a slow renderer.
    const result = await dock.evaluate((bar) => {
      const tap = (name: string) => {
        const button = bar.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
        button.click();
        return button.querySelector("svg")!.getAnimations({ subtree: true });
      };
      const first = tap("Events");
      const repeat = tap("Events");
      const chores = tap("Chores");
      const dining = tap("Dining");
      return {
        counts: [first.length, repeat.length, chores.length, dining.length],
        cancelled: [...first, ...repeat, ...chores].every(animation => animation.playState === "idle"),
      };
    });
    expect(result).toEqual({ counts: [1, 1, 2, 2], cancelled: true });
    await expect(page.getByRole("heading", { name: "Dining", level: 1 })).toBeVisible();
    const tapGym = () => dock.getByRole("button", { name: "Gym", exact: true }).evaluate(button => {
      if (!(button instanceof HTMLButtonElement)) throw new Error("Missing Gym button");
      button.click();
      return button.querySelector("svg")!.getAnimations({ subtree: true }).length;
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await tapGym()).toBe(0);
    await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.evaluate(() => { document.documentElement.dataset.lifeosMotion = "off"; });
    expect(await tapGym()).toBe(0);
  });

  test("the highlight of the tab bar follows a finger and opens the tab it is let go on", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();
    // The bar comes up with the end of the opening.
    await expect(page.locator(".lifeos-launch-screen")).toHaveCount(0);
    const center = async (name: string) => { const box = (await page.locator(".mobile-nav-wrap").getByRole("button", { name, exact: true }).boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
    const lens = async () => { const box = (await page.locator(".mobile-nav-wrap .nav-lens").boundingBox())!; return box.x + box.width / 2; };
    const [from, to] = [await center("Events"), await center("Dining")];
    await expect.poll(async () => Math.abs(await lens() - from.x)).toBeLessThan(3);
    await page.evaluate(async ({ from, to }) => {
      const target = document.elementFromPoint(from.x, from.y)!;
      const send = (type: string, x: number) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: "touch", clientX: x, clientY: from.y }));
      send("pointerdown", from.x);
      for (let step = 1; step <= 10; step += 1) { send("pointermove", from.x + (to.x - from.x) * step / 10); await new Promise(requestAnimationFrame); }
      send("pointerup", to.x);
    }, { from, to });
    await expect(page.getByRole("heading", { name: "Dining", level: 1 })).toBeVisible();
    await expect.poll(async () => Math.abs(await lens() - to.x)).toBeLessThan(3);
  });

  test("the highlight glides to a tapped tab instead of jumping", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".lifeos-launch-screen")).toHaveCount(0);
    await expect(page.locator(".mobile-nav-wrap .nav-lens")).toBeVisible();
    const seen = await page.evaluate(async () => {
      const bar = document.querySelector<HTMLElement>(".mobile-nav-wrap")!;
      const lens = bar.querySelector<HTMLElement>(".nav-lens")!;
      const left = () => lens.getBoundingClientRect().left;
      const from = left();
      bar.querySelector<HTMLElement>('[data-section="dining"]')!.click();
      const places: number[] = [];
      for (let frame = 0; frame < 60; frame += 1) { await new Promise(requestAnimationFrame); places.push(left()); }
      const to = places.at(-1)!;
      return places.filter((x) => x > from + (to - from) * .1 && x < from + (to - from) * .9).length;
    });
    expect(seen).toBeGreaterThan(1);
  });

  test("the theme and look are there before anything is painted", async ({ page }) => {
    // Without the app's code, only the page's own script can have set them.
    await page.route(/_next\/static\/.*\.js/, (route) => route.abort());
    await page.addInitScript(() => {
      localStorage.setItem("lifeos.profile-state.josh.v1:lifeos.appearance.v1", "light");
      localStorage.setItem("lifeos.profile-state.josh.v1:lifeos.preferences", JSON.stringify({ accent: "pink", lettering: "typed", corners: "sharp", motion: "calm" }));
    });
    await page.goto("/", { waitUntil: "load" });
    for (const [name, value] of [["theme", "light"], ["accent", "pink"], ["lettering", "typed"], ["corners", "sharp"], ["motion", "calm"], ["text", "standard"]]) {
      await expect(page.locator("html")).toHaveAttribute(`data-lifeos-${name}`, value);
    }
  });
});

test("Gym opens at the top after a long Dining menu, and each section keeps its own place", async ({ page }) => {
  await page.route("**/api/integrations/utd/dining/menu**", (route) => route.fulfill({ json: {
    periods: ["Breakfast", "Lunch", "Dinner"].map((name) => ({ id: name.toLowerCase(), name, categories: [{ id: `${name}-grill`, name: "Grill", items: Array.from({ length: 60 }, (_, item) => ({ id: `${name}-${item}`, name: `E2E dish ${item}`, calories: "450", labels: ["Vegetarian"] })) }] })),
    unavailable: false, date: new URL(route.request().url()).searchParams.get("date"), fetchedAt: new Date().toISOString(), source: "Dine On Campus", sourceUrl: "https://dineoncampus.com/utdallas",
  } }));
  await page.setViewportSize({ width: 393, height: 568 });
  await page.goto("/?view=utd#dining", { waitUntil: "networkidle" });
  const content = page.locator(".utd-hub_content");
  const station = content.getByRole("button", { name: /^Grill/ });
  await expect(station).toBeVisible();
  if (await station.getAttribute("aria-expanded") === "false") await station.click();
  await expect.poll(() => content.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(1_300);
  await content.evaluate((element) => element.scrollTo(0, 1_200));
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-scrolled", "true");
  await page.waitForTimeout(300);
  await openDockTab(page, "Gym");
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
  await page.waitForTimeout(400);
  expect(await content.evaluate((element) => element.scrollTop)).toBe(0);
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-scrolled", "false");
  await openDockTab(page, "Dining");
  await expect.poll(() => content.evaluate((element) => Math.round(element.scrollTop))).toBe(1_200);
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-scrolled", "true");
});

test("a chosen look is there from the first paint and never makes way for Pod's own", async ({ page }) => {
  await savePreferences(page, { accent: "pink", lettering: "typed", corners: "sharp", motion: "calm", textSize: "large" });
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { looks: seen });
    new MutationObserver((changes) => {
      for (const { target } of changes) { const { lifeosAccent, lifeosText } = (target as HTMLElement).dataset; if (lifeosAccent && lifeosText) seen.push(`${lifeosAccent} ${lifeosText}`); }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-lifeos-accent", "data-lifeos-text"] });
  });
  await page.goto("/?view=settings", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
  expect([...new Set(await page.evaluate(() => (window as unknown as { looks: string[] }).looks))]).toEqual(["pink large"]);
});

test("a second tap can return to Events while Dining is still loading", async ({ page }) => {
  await page.goto("/?view=upcoming");
  const dock = page.locator(".mobile-nav-wrap");
  await expect(dock.getByRole("button", { name: "Events" })).toBeVisible();
  await expect(page.locator(".lifeos-launch-screen")).toHaveCount(0);
  const route = await dock.evaluate((bar) => {
    const tap = (label: string) => bar.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
    tap("Dining");
    const first = location.hash;
    tap("Events");
    return [first, new URL(location.href).searchParams.get("view")];
  });
  expect(route).toEqual(["#dining", "upcoming"]);
  await expect(dock.getByRole("button", { name: "Events" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();
});

test("a Home Screen reopen in the same session keeps Gym and honors a Dining link", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { configurable: true, value: true }));
  await page.goto("/?view=utd#gym");
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/view=utd#gym$/);
  await page.goto("/?view=utd#dining");
  await expect(page.getByRole("heading", { name: "Dining", level: 1 })).toBeVisible();
});

for (const touch of [false, true]) {
  test(`a slow menu ${touch ? "leaves a new gesture alone" : "restores the saved offset"}`, async ({ page }) => {
    await page.addInitScript(() => sessionStorage.setItem("lifeos.profile-state.josh.v1:lifeos.utd-scroll.v1", '{"dining":1200}'));
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/integrations/utd/dining/menu**", async route => {
      await waiting;
      await route.fulfill({ json: {
        periods: ["Breakfast", "Lunch", "Dinner"].map(name => ({ id: name, name, categories: Array.from({ length: 40 }, (_, i) => ({
          id: `grill-${i}`, name: `Grill ${i}`, items: [{ id: `dish-${i}`, name: `Burger ${i}`, labels: [] }],
        })) })),
        unavailable: false, date: new URL(route.request().url()).searchParams.get("date"), fetchedAt: new Date().toISOString(), source: "Dine On Campus",
      } });
    });
    await page.goto("/?view=utd#dining");
    const content = page.locator(".utd-hub_content");
    await expect(page.getByRole("heading", { name: "Dining", level: 1 })).toBeVisible();
    await page.waitForTimeout(450);
    if (touch) await content.dispatchEvent("touchstart");
    release();
    await expect.poll(() => content.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(1300);
    await expect.poll(() => content.evaluate(el => Math.round(el.scrollTop))).toBe(touch ? 0 : 1200);
  });
}

test("a stalled retired push lookup cannot trap a profile switch", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    Object.defineProperty(navigator.serviceWorker, "getRegistration", {
      configurable: true,
      value: () => {
        sessionStorage.setItem("test.pushLookup", "pending");
        return new Promise(() => {});
      },
    });
  });
  await page.goto("/?view=utd#gym");
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
  await page.locator(".profile-corner").getByRole("button").click();
  await page.getByRole("button", { name: "Switch", exact: true }).click();
  expect(await page.evaluate(() => sessionStorage.getItem("test.pushLookup"))).toBe("pending");
  await page.getByRole("dialog", { name: "Who are you?" }).getByRole("button", { name: /^Joel/ }).click();
  await expect(page.getByRole("button", { name: "Profile and more, current profile Joel" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
});
