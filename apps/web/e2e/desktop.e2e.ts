import { expect, hold, openSettingsGroup, savePreferences, test } from "./fixtures";

/** The computer layout: a sidebar, a mouse and a keyboard. */
test.describe("LifeOS on a computer", () => {
  test.use({ viewport: { width: 1280, height: 560 }, isMobile: false, hasTouch: false });

  test("every screen scrolls with the mouse wheel while the sidebar stays put", async ({ page }) => {
    await savePreferences(page, { gymLayout: "detailed", choresLayout: "detailed" });
    for (const view of ["roommates", "utd#gym", "settings"]) {
      await page.goto(`/?view=${view}`, { waitUntil: "networkidle" });
      await page.mouse.move(800, 400);
      // Opening a section puts its saved scroll back once, so keep turning the wheel as a person would.
      await expect.poll(async () => {
        await page.mouse.wheel(0, 200);
        return page.evaluate(() => Math.max(
          ...[...document.querySelectorAll(".workspace, .utd-hub_content")].map((element) => element.scrollTop)));
      }, { message: view }).toBeGreaterThan(0);
      await expect(page.locator(".brand-lockup")).toBeInViewport();
    }
  });

  test("Settings opens one row at a time", async ({ page }) => {
    await page.goto("/?view=settings", { waitUntil: "networkidle" });
    await openSettingsGroup(page, "Tabs");
    await expect(page.getByLabel("Pod opens on")).toBeVisible();
    await openSettingsGroup(page, "Advanced");
    await expect(page.getByRole("button", { name: "Add routine" })).toBeVisible();
    await expect(page.getByLabel("Pod opens on")).toBeHidden();
  });

  test("right-click opens the same menu as a hold", async ({ page }) => {
    await page.goto("/?view=roommates", { waitUntil: "networkidle" });
    const row = page.getByRole("region", { name: "Your chores" }).locator(".simple-row").first();
    const title = await row.locator("strong").innerText();
    const menu = page.getByRole("dialog", { name: title });
    await row.locator(".simple-check").click({ button: "right" });
    await expect(menu.getByRole("button", { name: "Give to Joel" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await hold(page, row.locator(".simple-check"));
    await expect(menu).toBeVisible();
    // Like any menu on a computer, a click beside it closes it.
    await page.waitForTimeout(450); // Sooner, it would be the end of a double click (modal-sheet.tsx).
    await page.mouse.click(1200, 540);
    await expect(menu).toHaveCount(0);
    // Nothing above checked the chore.
    await expect(row.locator(".simple-check")).toHaveAttribute("aria-pressed", "false");

    await page.locator(".sidebar").getByRole("button", { name: "Dining", exact: true }).click({ button: "right" });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Edit tabs" })).toHaveCount(0);
  });
  test("a menu opens at the pointer and stays inside the window", async ({ page }) => {
    await page.goto("/?view=roommates", { waitUntil: "networkidle" });
    const row = page.getByRole("region", { name: "Your chores" }).locator(".simple-row").first();
    const menu = page.getByRole("dialog", { name: await row.locator("strong").innerText() });
    const box = (await row.boundingBox())!;
    const settled = async () => { await menu.evaluate((sheet) => Promise.all(sheet.getAnimations().map((motion) => motion.finished))); return (await menu.boundingBox())!; };
    await page.mouse.click(box.x + 90, box.y + 20, { button: "right" });
    const near = await settled();
    expect(Math.abs(near.x - box.x - 90) + Math.abs(near.y - box.y - 20)).toBeLessThan(3);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    // Where the window ends, it opens on the pointer's other side.
    await page.setViewportSize({ width: 800, height: 560 });
    await row.locator(".hold-more").click();
    const edge = await settled();
    expect(edge.x + edge.width).toBeLessThanOrEqual(800);
    expect(edge.y + edge.height).toBeLessThanOrEqual(560);
  });

  test("every screen starts with its title in the same place and fits its width", async ({ page }) => {
    test.slow(); // Eight screens at three sizes.
    const titles = page.locator("h1").filter({ visible: true });
    for (const width of [768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const places: Record<string, string> = {};
      for (const view of ["home", "upcoming", "utd#gym", "roommates", "utd#dining", "utd#hours", "todo", "settings"]) {
        await page.goto("about:blank");
        await page.goto(`/?view=${view}`, { waitUntil: "networkidle" });
        await expect(titles).toHaveCount(1);
        const box = (await titles.boundingBox())!;
        places[view] = `${Math.round(box.x)},${Math.round(box.y)}`;
        expect(await page.evaluate(() => [...document.querySelectorAll(".workspace, .utd-hub_content")].filter((page) => page.scrollWidth > page.clientWidth + 1).length), `${view} at ${width}`).toBe(0);
      }
      expect(new Set(Object.values(places)).size, `${width}: ${JSON.stringify(places)}`).toBe(1);
    }
  });

  test("the workout and its finish screen keep their places, so a click on reps never logs a set", async ({ page }) => {
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    await page.getByRole("region", { name: "Next workout" }).getByRole("button", { name: /^Start / }).click();
    const log = page.getByRole("region", { name: "Active workout" });
    await log.getByRole("button", { name: "Focus mode" }).click();
    /** What a click in the middle of each control lands on. */
    const covered = (controls: string) => page.evaluate((selector) => [...document.querySelectorAll<HTMLElement>(selector)].filter((control) => {
      const box = control.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return !hit || !control.contains(hit);
    }).map((control) => control.getAttribute("aria-label") ?? control.textContent), controls);
    for (const [width, height] of [[1280, 560], [768, 1024], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      await expect(log.getByRole("button", { name: /More reps$/ })).toBeVisible();
      await expect.poll(() => covered(".gym-focus :is(.focus-dial > *, .focus-sets > button:first-child, .focus-log)"), { message: `workout at ${width}` }).toEqual([]);
    }
    const weight = log.locator(".focus-dial input").first();
    await weight.fill("100");
    await weight.press("Tab");
    await log.getByRole("button", { name: /More reps$/ }).click();
    await expect(log.getByRole("progressbar", { name: "Workout progress" })).toHaveAttribute("aria-valuenow", "0");
    await log.getByRole("button", { name: "Log set 1" }).click();
    await log.getByRole("button", { name: "Finish early" }).click();
    await page.getByRole("alertdialog", { name: "Finish workout?" }).getByRole("button", { name: "Finish workout" }).click();
    const recap = page.locator(".gym-recap");
    await expect(recap.getByRole("button", { name: "Done" })).toBeVisible();
    for (const [width, height] of [[1280, 560], [768, 1024], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      const overlaps = await recap.evaluate((screen) => {
        const parts = [...screen.children].filter((part) => getComputedStyle(part).position !== "absolute").map((part) => ({ name: part.className || part.tagName, box: part.getBoundingClientRect() })).filter(({ box }) => box.height > 0);
        return parts.flatMap((part, index) => parts.slice(index + 1).filter(({ box }) => box.top < part.box.bottom - 1 && part.box.top < box.bottom - 1).map(({ name }) => `${part.name} / ${name}`));
      });
      expect(overlaps, `finish screen at ${width}`).toEqual([]);
    }
  });
  test("keyboard search finds a screen by its title and offers only the workout that is open", async ({ page }) => {
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    const search = async (words: string) => {
      await page.keyboard.press("Control+k");
      await page.getByRole("combobox", { name: "Go to or add" }).fill(words);
    };
    await search("campus hours");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Campus hours", level: 1 })).toBeVisible();
    await search("start upper a");
    await page.keyboard.press("Enter");
    const log = page.getByRole("region", { name: "Active workout" });
    await expect(log).toBeVisible();
    await log.getByRole("button", { name: "Close", exact: false }).first().click();
    await expect(log).toHaveCount(0);
    await search("lower b");
    await expect(page.getByRole("option", { name: /Start/ })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Go to or add" }).fill("continue");
    await expect(page.getByRole("option").first()).toHaveText(/^Continue Upper A/);
    await page.keyboard.press("Enter");
    await expect(log).toBeVisible();
  });

  test("arrow keys choose a vibe and a color, and Tab stops once in each", async ({ page }) => {
    await page.goto("/?view=settings", { waitUntil: "networkidle" });
    await openSettingsGroup(page, "Customize the look");
    for (const [group, first, key, next] of [["Vibe", "Pod", "ArrowLeft", null], ["Color", "Pod", "ArrowRight", "By tab"]] as const) {
      const options = page.getByRole("radiogroup", { name: group }).getByRole("radio");
      await options.first().click();
      await expect(options.first()).toHaveText(first);
      await options.first().press(key);
      const chosen = next === null ? options.last() : options.filter({ hasText: next });
      await expect(chosen).toBeFocused();
      await expect(chosen).toHaveAttribute("aria-checked", "true");
      expect(await options.evaluateAll((all) => all.filter((option) => (option as HTMLElement).tabIndex === 0).length)).toBe(1);
    }
  });

  test("the focus outline fits inside a menu", async ({ page }) => {
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Next workout", exact: true }).click({ button: "right" });
    const action = page.getByRole("dialog", { name: "Next workout" }).getByRole("button", { name: "Move earlier" });
    await action.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(action).toBeFocused();
    // The menu clips what reaches past a row.
    expect(await action.evaluate((row) => { const style = getComputedStyle(row); return parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth); })).toBeLessThanOrEqual(0);
  });

  test("a tablet keeps Tide's name in its strip, and an event's symbol clear of its words", async ({ page }) => {
    const start = new Date(Date.now() + 26 * 3_600_000);
    await page.route("**/api/events/dallas", (route) => route.fulfill({ json: { events: [{ externalId: "e2e:long", title: "Stand-up Comedy Showcase with a rather long title that wraps", start: start.toISOString(), end: new Date(start.getTime() + 7_200_000).toISOString(), allDay: false, venue: "Mic Drop Comedy Plano at Legacy West", miles: 8, url: "https://example.com/long", sourceIds: ["visit-plano"], cost: "$25" }] } }));
    for (const textSize of ["standard", "large"]) {
      await page.addInitScript((size) => localStorage.setItem("lifeos.profile-state.josh.v1:lifeos.preferences", JSON.stringify({ tabs: ["calendar", "gym", "chores", "dining"], tideTab: true, tideBar: true, textSize: size })), textSize);
      await page.setViewportSize({ width: 768, height: 1024 });
      await page.goto("/?view=upcoming", { waitUntil: "networkidle" });
      const strip = page.locator(".orca-bar_open");
      await expect(strip).toBeVisible();
      const cut = await strip.evaluate((bar) => [bar, ...bar.querySelectorAll(".orca-bar_copy > *, .orca-bar_meters")].filter((part) => part.scrollWidth > part.clientWidth + 1).map((part) => part.textContent));
      expect(cut, textSize).toEqual([]);
      const poster = page.locator(".event-poster[data-lead]");
      const gap = await poster.evaluate((card) => card.querySelector(".event-poster_copy")!.getBoundingClientRect().top - card.querySelector(".event-art svg")!.getBoundingClientRect().bottom);
      expect(gap, textSize).toBeGreaterThanOrEqual(0);
    }
  });
  test("Comet links keep each word on one line at every text size", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const link = page.locator(".sidebar .comet-links").getByRole("link", { name: "CourseBook" });
    const lines = await link.evaluate((element) => ["small", "default", "large"].map((size) => {
      document.documentElement.dataset.lifeosText = size;
      const words = document.createRange();
      words.selectNodeContents(element.lastChild!);
      return words.getClientRects().length;
    }));
    expect(lines).toEqual([1, 1, 1]);
  });

  test("Comet links work from the sidebar and keyboard search", async ({ page }) => {
    await page.goto("/");
    const links = page.locator(".sidebar").getByRole("navigation", { name: "Comet links" });
    await expect(links.getByRole("link", { name: "Canvas" })).toHaveAttribute("href", "https://elearning.utdallas.edu/");
    await expect(links.locator('a[target="_blank"][rel~="noopener"]')).toHaveCount(6);
    await page.locator(".sidebar-search").click();
    const input = page.getByRole("combobox", { name: "Go to or add" });
    await input.fill("Orion");
    await expect(page.getByRole("option", { name: /Galaxy/ })).toBeVisible();
    await input.fill("eLearning");
    await expect(page.getByRole("option", { name: /Canvas/ })).toBeVisible();
  });
});
