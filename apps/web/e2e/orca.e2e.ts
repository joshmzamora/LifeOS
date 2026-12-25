import { DETAILED, expect, openDockTab, openSettingsGroup, savePreferences, test } from "./fixtures";

/**
 * The suite orca (docs/ORCA.md): one shared pet for Josh, Joel and Arav.
 * Chores feed it, workouts train it, and its name is shared by every profile.
 */
/** Without a Tide tab, Tide sits in a strip above the other tabs instead. */
const STRIP = { ...DETAILED, tabs: ["calendar", "gym", "chores", "dining"], tideTab: true };
const water = '.tide-water > canvas[data-ready]';

test.describe("Tide's own screen", () => {
  test("fits one screen without scrolling, down to the smallest phone", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator(".orca-bar")).toHaveCount(0);
    await openDockTab(page, "Tide");
    await expect(page).toHaveURL(/view=tide/);
    for (const size of [{ width: 393, height: 852 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(size);
      for (const panel of ["Week", "Tricks", "World", "Badges", "Crew"]) {
        const tab = page.getByRole("button", { name: panel, exact: true });
        await page.locator(".tide-toys").getByRole("button", { name: "More" }).click();
        if (panel !== "Week") await tab.click();
        await expect(page.getByRole("region", { name: panel })).toBeVisible();
        const spill = await page.evaluate(() => {
          const over = (element: Element) => Math.max(element.scrollHeight - element.clientHeight, element.scrollWidth - element.clientWidth);
          const dock = document.querySelector(".mobile-nav-wrap")!.getBoundingClientRect().top;
          return [over(document.querySelector(".workspace")!), over(document.querySelector(".tide-panel")!), document.querySelector(".tide-foot")!.getBoundingClientRect().bottom > dock ? 1 : 0];
        });
        expect(spill, `${panel} at ${size.width}`).toEqual([0, 0, 0]);
        await tab.click();
      }
      await page.getByRole("button", { name: "Extras", exact: true }).click();
      const extras = page.getByRole("region", { name: "Extras" });
      await expect(extras).toBeVisible();
      expect(await extras.evaluate((panel) => [panel.scrollHeight - panel.clientHeight, panel.scrollWidth - panel.clientWidth, document.querySelector(".tide-foot")!.getBoundingClientRect().bottom > document.querySelector(".mobile-nav-wrap")!.getBoundingClientRect().top ? 1 : 0]), `Extras at ${size.width}`).toEqual([0, 0, 0]);
      await extras.getByRole("button", { name: "Close Extras" }).click();
    }
  });

  test("a panel closes with its X on a phone on its side, and Crew fits its smallest panel", async ({ page }) => {
    await savePreferences(page, { textSize: "large" });
    await page.goto("/?view=tide", { waitUntil: "networkidle" });
    for (const [width, height] of [[844, 390], [667, 375], [568, 320], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await page.locator(".tide-toys").getByRole("button", { name: "More" }).click();
      // Two rewards to claim at once are the most a week can hold.
      const panelOfWeek = page.getByRole("region", { name: "Week" });
      await panelOfWeek.evaluate((panel) => { for (const value of panel.querySelectorAll("li > :last-child")) value.outerHTML = '<button class="tide-claim" style="animation: none">Claim 40 XP</button>'; });
      const week = await panelOfWeek.evaluate((panel) => {
        const { bottom } = panel.getBoundingClientRect();
        return [...panel.querySelectorAll("li *")].filter((part) => part.getBoundingClientRect().bottom > bottom).map((part) => part.textContent);
      });
      expect(week, `Week at ${width}x${height}`).toEqual([]);
      await page.getByRole("button", { name: "Crew", exact: true }).click();
      const crew = page.getByRole("region", { name: "Crew" });
      // Totals as they are after a few months.
      await crew.evaluate((panel) => panel.querySelectorAll("li b").forEach((total) => { total.firstChild!.textContent = "12,345"; }));
      const spill = await crew.evaluate((panel) => {
        const { bottom, right } = panel.getBoundingClientRect();
        const rows = [...panel.querySelectorAll("li")];
        return rows.filter((row, index) => [...row.querySelectorAll("*")].some((part) => {
          const box = part.getBoundingClientRect();
          return box.bottom > bottom || box.right > right || (rows[index + 1] && box.bottom > rows[index + 1].getBoundingClientRect().top + 1);
        })).map((row) => row.textContent);
      });
      expect(spill, `${width}x${height}`).toEqual([]);
      await crew.getByRole("button", { name: "Close Crew" }).click({ timeout: 3_000 });
      await expect(crew).toHaveCount(0);
      await expect(page.locator(".profile-corner button")).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Profiles" })).toHaveCount(0);
    }
  });

  test("plays, claims a reward once and keeps the way back to the last tab", async ({ page }) => {
    await savePreferences(page, DETAILED);
    await page.goto("/", { waitUntil: "networkidle" });
    await openDockTab(page, "Chores");
    const mine = page.getByRole("region", { name: "Yours this week" });
    await expect(mine.locator(".suite-instance").first()).toBeVisible();
    for (const button of (await mine.getByRole("button", { name: /^Complete / }).all()).reverse()) await button.click();
    await openDockTab(page, "Tide");
    const line = page.locator(".tide-line");
    await page.getByRole("button", { name: "Ball", exact: true }).click();
    await expect(line).toHaveText("Good catch.");
    await page.getByRole("button", { name: "Trick", exact: true }).click();
    await expect(line).toHaveText("Hoop jump!");
    await page.locator(".tide-toys").getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Tricks", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Spin unlocks after/ })).toBeDisabled();
    const xp = page.locator(".tide-name p");
    const before = await xp.innerText();
    await page.getByRole("button", { name: "Play Hoop jump" }).click();
    await expect(xp).toHaveText(before);
    await page.getByRole("button", { name: "Week", exact: true }).click();
    // The Chores tab stays mounted behind this one, with its own "Claimed".
    const week = page.getByRole("region", { name: "Week" });
    const claim = week.getByRole("button", { name: /^Claim \d+ XP$/ }).first();
    await claim.click();
    await expect(week.getByText("Claimed", { exact: true }).first()).toBeVisible();
    await expect(xp).not.toHaveText(before);
    const claimed = await week.getByText("Claimed", { exact: true }).count();
    await page.reload({ waitUntil: "networkidle" });
    await page.locator(".tide-toys").getByRole("button", { name: "More" }).click();
    await expect(week.getByText("Claimed", { exact: true })).toHaveCount(claimed);
  });

  test("follows a finger, and a tap pets", async ({ page }) => {
    await page.goto("/?view=tide", { waitUntil: "networkidle" });
    const line = page.locator(".tide-line");
    await page.mouse.move(200, 300);
    await page.mouse.down();
    await page.mouse.move(90, 380, { steps: 6 });
    await expect(line).toHaveText(/is following you\.$/);
    await page.mouse.up();
    // Letting go of a drag is not a tap.
    await expect(line).toHaveText(/is following you\.$/);
    await page.mouse.click(200, 300);
    await expect(line).toHaveText(/loves that\.$|woke up for you\.$|leans into your hand\.$|^That tickles!$/);
  });

  test("shows the drawn Tide when the model can't load, and stands still when asked", async ({ page }) => {
    await page.route("**/tide-v1.glb", (route) => route.abort());
    await page.goto("/?view=tide", { waitUntil: "networkidle" });
    await expect(page.locator(".tide-water .orca-swim")).toBeVisible();
    await expect(page.locator(water)).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator(".tide-water")).toHaveAttribute("data-still", "true");
    await expect(page.locator(".tide-water animate")).toHaveCount(0);
  });

  test("comes back after the phone takes its graphics memory, and makes room for a banner", async ({ page, context }) => {
    await page.goto("/?view=tide", { waitUntil: "networkidle" });
    test.skip(await page.evaluate(() => !document.createElement("canvas").getContext("webgl2")), "No WebGL here");
    await expect(page.locator(water)).toHaveCount(2, { timeout: 20_000 });
    await page.evaluate((canvases) => document.querySelectorAll<HTMLCanvasElement>(canvases).forEach((canvas) => {
      canvas.dataset.old = "";
      canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
    }), water);
    await expect(page.locator(`${water}:not([data-old])`)).toHaveCount(2, { timeout: 20_000 });

    await context.setOffline(true);
    await page.evaluate(() => {
      const banner = document.createElement("div");
      banner.className = "connection-banner lifeos-workspace-banner";
      banner.textContent = "You’re offline. This is what’s saved here.";
      document.querySelector(".workspace")!.prepend(banner);
    });
    const [foot, dock] = await page.evaluate(() => [document.querySelector(".tide-foot")!.getBoundingClientRect().bottom, document.querySelector(".mobile-nav-wrap")!.getBoundingClientRect().top]);
    expect(foot).toBeLessThanOrEqual(dock);
    await context.setOffline(false);
  });

  test("a new name reaches another profile", async ({ browser, page }) => {
    const name = `Orca ${Date.now().toString(36).slice(-4)}`;
    const rename = async (to: string) => {
      await page.getByRole("button", { name: "Extras", exact: true }).click();
      await page.getByRole("button", { name: /^Rename / }).click();
      await page.getByLabel("Orca name").fill(to);
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toContainText(to);
    };
    await page.goto("/?view=tide", { waitUntil: "networkidle" });
    await rename(name);
    const other = await browser.newPage();
    await other.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "arav"));
    await other.goto(page.url());
    await expect(other.getByRole("heading", { level: 1 })).toContainText(name);
    await other.close();
    // Put the shared default back so later runs start from the same name.
    await rename("Tide");
  });
});

test.describe("Tide's strip, for a bar without its tab", () => {
  test.beforeEach(({ page }) => savePreferences(page, STRIP));

  test("sits above every tab, is fed when a chore is done and opens the screen", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const bar = page.locator(".orca-bar");
    for (const tab of ["Events", "Gym", "Chores", "Dining"] as const) {
      await openDockTab(page, tab);
      await expect(bar).toBeVisible();
    }
    // Profile screens leave the bar out.
    await page.locator(".profile-corner").getByRole("button").click();
    await page.getByRole("dialog", { name: "Profiles" }).getByRole("button", { name: /^Settings/ }).click();
    await expect(bar).toBeHidden();

    await openDockTab(page, "Chores");
    const weekly = page.locator(".suite-week .suite-instance");
    await expect(weekly).toHaveCount(6);
    expect(new Set(await weekly.locator("strong").allTextContents()).size).toBe(6);
    await page.getByRole("button", { name: "Just mine" }).click();
    await expect(weekly).toHaveCount(2);
    await page.getByRole("button", { name: "Whole suite", exact: true }).click();
    await expect(weekly).toHaveCount(6);
    // Other tests share this suite, so finish whatever is left.
    await page.getByRole("button", { name: /^Complete / }).first().click();
    await expect(page.locator(".lifeos-toast").filter({ hasText: /You fed / })).toBeVisible();
    await expect(page.locator(".orca-scene[data-act=\"fish\"]")).toBeVisible();

    await page.locator(".orca-bar_open").click();
    await expect(page.getByRole("heading", { level: 1, name: /^Tide/ })).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Chores" })).toBeVisible();
  });

  test("ocean motion is a device preference, and Reduce Motion works while the app is open", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/", { waitUntil: "networkidle" });
    const bar = page.locator(".orca-bar");
    await expect(bar.locator('animate[attributeName="d"]')).toHaveCount(1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(bar.locator("animate")).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/?view=settings", { waitUntil: "networkidle" });
    await openSettingsGroup(page, "Customize the look");
    await page.getByRole("switch", { name: /^Ocean motion/ }).click();
    await page.goto("/?view=upcoming", { waitUntil: "networkidle" });
    await expect(bar.locator(".orca-body")).toHaveCSS("animation-name", "none");
    await expect(bar.locator("animate")).toHaveCount(0);
  });

  test("keeps the illustrated orca when the model is offline", async ({ page }) => {
    await page.route("**/tide-v1.glb", route => route.abort());
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator(".orca-bar .orca-swim")).toBeVisible();
    await expect(page.locator(".orca-bar canvas")).toBeHidden();
  });
});

test("on the smallest phone a long name stays clear of the meters, and Save can be seen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?view=tide", { waitUntil: "networkidle" });
  const rename = async (name: string) => {
    await page.getByRole("button", { name: "Extras" }).click();
    await page.getByRole("button", { name: /^Rename / }).click();
    await page.getByLabel("Orca name").fill(name);
    const save = page.getByRole("button", { name: "Save" });
    expect(await save.evaluate((button) => getComputedStyle(button).backgroundColor)).not.toMatch(/, 0(\.\d+)?\)|transparent|\/ 0/);
    await save.click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  };
  await rename("Sir Splashington the Mag");
  const level = (await page.locator(".tide-name p").boundingBox())!;
  const meters = (await page.locator(".tide-goals").boundingBox())!;
  expect(level.y + level.height).toBeLessThanOrEqual(meters.y);
  await rename("Tide");
});
