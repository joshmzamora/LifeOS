import { expect, hold, openDockTab, openMoreScreen, openSettingsGroup, test, uniqueTitle, startInApp } from "./fixtures";

/** The default Gym and Chores: what to do next, and nothing else. */
test.describe("Simple Gym and Chores on iPhone", () => {
  const points = /\bXP\b|\bTide\b|orca|quest|unlock/i;

  test("Gym shows the next workout with one Start button, and never mentions Tide", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await openDockTab(page, "Gym");
    const next = page.getByRole("region", { name: "Next workout" });
    await expect(next.getByRole("heading", { name: "Upper A" })).toBeVisible();
    await expect(page.locator(".orca-bar")).toHaveCount(0);
    expect(await page.locator(".workspace").innerText()).not.toMatch(points);

    await page.getByRole("button", { name: /^Lower A/ }).first().click();
    await expect(next.getByRole("heading", { name: "Lower A" })).toBeVisible();
    await page.getByRole("button", { name: /^Upper A/ }).first().click();
    await next.getByRole("button", { name: "Start Upper A" }).click();
    await page.getByRole("button", { name: "Focus mode" }).click();

    const log = page.locator(".gym-surface_shell");
    // One exercise at a time: the set is filled in, so one tap logs it.
    await expect(log.getByRole("heading", { name: "Smith Bench Press" })).toBeVisible();
    await log.getByLabel("Smith Bench Press weight").fill("95");
    await log.getByLabel("Smith Bench Press weight").press("Enter");
    await log.getByRole("button", { name: "Log set 1" }).click();
    await expect(log.getByRole("button", { name: "Set 1, 95 × 8, done" })).toBeVisible();
    await expect(log.getByRole("button", { name: "Log set 2" })).toBeVisible();
    await log.getByRole("button", { name: "Next exercise" }).click();
    await expect(log.getByRole("heading", { name: "Lat Pulldown" })).toBeVisible();
    // The whole workout is one button away, to go back to what was started or on to anything else.
    await log.getByRole("button", { name: "Do another" }).click();
    const all = page.getByRole("dialog", { name: "Your workout" });
    await expect(all.getByRole("listitem").first()).toContainText("1 of 3 sets");
    await all.getByRole("button", { name: /Smith Bench Press.*1 of 3 sets/ }).click();
    await expect(log.getByRole("heading", { name: "Smith Bench Press" })).toBeVisible();
    expect(await log.innerText()).not.toMatch(points);
    await log.getByRole("button", { name: "Finish early" }).click();
    // Send the stray second click as the recap mounts. Waiting for Playwright's
    // stability checks and text assertions can outlast the 600 ms guard.
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        const undo = Array.from(document.querySelectorAll<HTMLButtonElement>(".gym-recap button"))
          .find(button => button.textContent === "Undo finish");
        if (!undo) return;
        observer.disconnect();
        undo.click();
        undo.dataset.earlyClick = "sent";
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
    await page.getByRole("alertdialog").getByRole("button", { name: "Finish workout" }).click();
    const recap = page.locator(".gym-recap");
    await expect(recap).toContainText("That’s done.");
    await expect(recap).toContainText(/sets?/);
    await expect(recap.getByRole("button", { name: "Undo finish" })).toHaveAttribute("data-early-click", "sent");
    await expect(recap).toBeVisible();
    await page.waitForTimeout(700);
    await recap.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: /^Past workouts/ }).click();
    await expect(page.locator(".gym-surface_historySummary", { hasText: "Upper A" }).filter({ visible: true })).toHaveCount(1);

    // The same hold works on a past workout.
    await hold(page, page.locator(".gym-surface_historySummary").first());
    const menu = page.getByRole("dialog", { name: "Upper A" });
    await expect(menu.getByRole("button", { name: "Do it again" })).toBeVisible();
    await menu.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Close Gym" }).click();
    await expect(next.getByRole("heading", { name: "Lower A" })).toBeVisible();
  });

  test("moving a chore keeps the original until the suite accepts it", async ({ page }) => {
    const title = uniqueTitle("Scrub sink");
    await page.goto("/?view=roommates", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Add a chore" }).click();
    const form = page.getByRole("dialog", { name: "Add a chore" });
    await form.getByLabel("Chore name").fill(title);
    await form.getByRole("button", { name: "Just me" }).click();
    await expect(form.getByText("Only you see this.", { exact: true })).toBeVisible();
    await form.getByRole("button", { name: "Add", exact: true }).click();
    const original = page.getByRole("list", { name: "Private chores for today" }).getByRole("button", { name: title });
    const share = async () => {
      await expect(original).toBeVisible();
      await hold(page, original);
      await page.getByText("Share with roommates", { exact: true }).click();
    };
    await page.route("**/api/shared-suite", route => route.request().method() === "POST" ? route.abort() : route.continue());
    await share();
    await expect(page.getByText(/Sharing is pending/)).toBeVisible();
    await expect(original).toBeVisible();
    // Back online it finishes without another tap.
    await page.unroute("**/api/shared-suite");
    await expect(original).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Your chores" }).getByRole("button", { name: title })).toHaveCount(1);
  });

  test("sharing a chore while the suite can't be reached finishes by itself, also after a restart", async ({ page }) => {
    const title = uniqueTitle("Shake rug");
    const chores = () => page.goto("/?view=roommates", { waitUntil: "networkidle" });
    await chores();
    await page.getByRole("button", { name: "Add a chore" }).click();
    const form = page.getByRole("dialog", { name: "Add a chore" });
    await form.getByLabel("Chore name").fill(title);
    await form.getByRole("button", { name: "Just me" }).click();
    await form.getByRole("button", { name: "Add", exact: true }).click();
    const original = page.getByRole("list", { name: "Private chores for today" }).getByRole("button", { name: title });
    await expect(original).toBeVisible();
    await page.route("**/api/shared-suite", (route) => route.request().method() === "POST" ? route.abort() : route.continue());
    await hold(page, original);
    await page.getByText("Share with roommates", { exact: true }).click();
    await expect(page.getByText(/Sharing is pending/)).toBeVisible();
    await expect(original).toBeVisible();
    await page.unroute("**/api/shared-suite");
    await chores();
    await expect(original).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Your chores" }).getByRole("button", { name: title })).toHaveCount(1);
    await expect(page.getByText(/Sharing is pending/)).toHaveCount(0);
  });

  test("a chore just for you leaves when it is done and comes back when it is due", async ({ page }) => {
    const title = uniqueTitle("Wash sheets");
    await page.goto("/", { waitUntil: "networkidle" });
    await openDockTab(page, "Chores");
    await page.getByRole("button", { name: "Add a chore" }).click();
    const form = page.getByRole("dialog", { name: "Add a chore" });
    await form.getByLabel("Chore name").fill(title);
    await form.getByRole("button", { name: "Just me" }).click();
    await form.getByRole("button", { name: "Weekly", exact: true }).click();
    await form.getByRole("button", { name: "Add", exact: true }).click();

    const today = page.getByRole("list", { name: "Private chores for today" });
    const chore = today.getByRole("button", { name: title });
    await expect(chore).toHaveAttribute("aria-pressed", "false");
    await chore.click();
    await expect(chore).toHaveAttribute("aria-pressed", "true");
    // The next round exists, folded away, and today's stays checked.
    const later = page.getByRole("region", { name: "Just you" }).locator("summary");
    await expect(later).toContainText("Later");
    await expect(today.getByText(title)).toHaveCount(1);
    await later.click();
    const next = page.getByRole("list", { name: "Private chores for later" });
    await expect(next.getByText(title)).toHaveCount(1);

    await page.reload({ waitUntil: "networkidle" });
    await expect(chore).toHaveAttribute("aria-pressed", "true");
    // Taking it back also takes back the next round.
    await chore.click();
    await expect(chore).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("region", { name: "Just you" }).getByText(title)).toHaveCount(1);
  });

  test("a chore added on one phone can be checked off on a roommate's", async ({ browser, page }) => {
    const title = uniqueTitle("Buy sponges");
    await page.goto("/", { waitUntil: "networkidle" });
    await openDockTab(page, "Chores");
    await expect(page.locator(".orca-bar")).toHaveCount(0);
    await page.getByRole("button", { name: "Add a chore" }).click();
    const form = page.getByRole("dialog", { name: "Add a chore" });
    await form.getByLabel("Chore name").fill(title);
    await form.getByRole("button", { name: "Joel" }).click();
    await form.getByRole("button", { name: "Add", exact: true }).click();
    await page.locator(".simple-person", { hasText: "Joel" }).locator("summary").click();
    await expect(page.getByRole("button", { name: title })).toBeVisible();
    expect(await page.locator(".workspace").innerText()).not.toMatch(points);

    const joel = await browser.newPage();
    await startInApp(joel);
    await joel.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "joel"));
    await joel.goto(new URL("/?view=roommates", page.url()).href);
    const mine = joel.getByRole("region", { name: "Your chores" }).getByRole("button", { name: title });
    await mine.click();
    await expect(mine).toHaveAttribute("aria-pressed", "true");
    // Josh's open screen follows along without a reload.
    await expect(page.getByRole("button", { name: title })).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
    await joel.close();

    await hold(page, page.getByRole("button", { name: title }));
    await page.getByRole("button", { name: "Remove for everyone" }).click();
    await expect(page.getByRole("button", { name: title })).toHaveCount(0);
  });
});

test.describe("Customizing Pod on iPhone", () => {
  const labels = /^(Events|Gym|Chores|Dining|Tide|Hours|To Do|Settings|Josh)$/;

  test("hold a tab to move, remove and add tabs, and they stay after a reload", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    const dock = page.locator(".mobile-nav-wrap");
    const tabs = async () => (await dock.locator(".navigation-simple_label").allTextContents()).filter((label) => labels.test(label));
    const gym = (await dock.getByRole("button", { name: "Gym", exact: true }).boundingBox())!;
    const dining = (await dock.getByRole("button", { name: "Dining", exact: true }).boundingBox())!;
    const y = gym.y + gym.height / 2;
    await page.mouse.move(gym.x + gym.width / 2, y);
    await page.mouse.down();
    await page.waitForTimeout(650);
    await page.mouse.move(dining.x + dining.width / 2, y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(tabs).toEqual(["Events", "Chores", "Dining", "Gym", "Tide"]);
    // Dragging a tab never opens it.
    await expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();

    await dock.getByRole("button", { name: "Remove Dining" }).click();
    await dock.getByRole("button", { name: "Add To Do" }).click();
    await dock.getByRole("button", { name: "Done", exact: true }).click();
    await page.reload({ waitUntil: "networkidle" });
    await expect.poll(tabs).toEqual(["Events", "Chores", "Gym", "Tide", "To Do"]);
    await dock.getByRole("button", { name: "Tide", exact: true }).click();
    await expect(page.getByRole("heading", { name: /^Tide/, level: 1 })).toBeVisible();
  });

  test("Settings switches layouts, color and the screen Pod opens on", async ({ browser, page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await openMoreScreen(page, "Settings");
    await openSettingsGroup(page, "Gym and Chores");
    await page.getByLabel("Gym layout").selectOption("detailed");
    await openSettingsGroup(page, "Tabs");
    await page.getByLabel("Pod opens on").selectOption("gym");
    await openSettingsGroup(page, "Customize the look");
    await page.getByRole("radio", { name: "Pink" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-lifeos-accent", "pink");
    const state = await page.context().storageState({ indexedDB: true });

    // A fresh launch: saved settings, but no open session.
    const launch = await browser.newContext({ storageState: state, baseURL: page.url(), serviceWorkers: "block" });
    const app = await launch.newPage();
    await startInApp(app);
    await app.goto("/");
    await expect(app.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
    await expect(app.getByRole("group", { name: "Workout split" })).toBeVisible();
    await launch.close();

    await openSettingsGroup(page, "Advanced");
    await page.getByRole("button", { name: "Reset look, tabs and layouts" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Reset", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-lifeos-accent", "pod");
    await expect(page.getByLabel("Gym layout")).toHaveValue("simple");
  });

  test("a vibe changes color, lettering, corners and motion together, and each can be changed alone", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await openMoreScreen(page, "Settings");
    const vibe = (name: string) => page.getByRole("radiogroup", { name: "Vibe" }).getByRole("radio", { name });
    await expect(vibe("Pod")).toHaveAttribute("aria-checked", "true");
    await vibe("Arcade").click();
    for (const [name, value] of [["accent", "purple"], ["lettering", "typed"], ["corners", "sharp"], ["motion", "snappy"]]) {
      await expect(page.locator("html")).toHaveAttribute(`data-lifeos-${name}`, value);
    }
    await openSettingsGroup(page, "Customize the look");
    await page.getByLabel("Corners").selectOption("round");
    await expect(vibe("Arcade")).toHaveAttribute("aria-checked", "false");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-lifeos-corners", "round");
    await expect(page.locator("html")).toHaveAttribute("data-lifeos-lettering", "typed");
  });
});

test("a full dock can swap a tab without losing the removed screen", async ({ page }) => {
  await page.goto("/");
  const dock = page.locator(".mobile-nav-wrap");
  await expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();
  await hold(page, dock.getByRole("button", { name: "Gym" }));
  await dock.getByRole("button", { name: "Swap in To Do" }).click();
  await dock.getByRole("button", { name: "Replace Gym with To Do" }).click();
  await dock.getByRole("button", { name: "Done" }).click();
  await expect(dock.locator("[data-index='1']")).toHaveAccessibleName("To Do");
  await page.locator(".profile-corner button").click();
  const sheet = page.getByRole("dialog", { name: "Profiles" });
  await expect(sheet.getByRole("navigation", { name: "Comet links" }).getByRole("link")).toHaveCount(6);
  await sheet.getByRole("button", { name: "Gym", exact: true }).click();
  await expect(page.getByRole("region", { name: "Next workout" })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();
});

test("Settings fits a 320px phone in every lettering and text size", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?view=settings", { waitUntil: "networkidle" });
  await openSettingsGroup(page, "Advanced");
  for (const textSize of ["standard", "large"]) for (const lettering of ["round", "bookish", "typed", "poster"]) {
    await page.evaluate(([size, font]) => Object.assign(document.documentElement.dataset, { lifeosText: size, lifeosLettering: font }), [textSize, lettering]);
    for (const group of ["Tabs", "Gym and Chores", "Advanced"] as const) {
      await openSettingsGroup(page, group);
      const cut = await page.evaluate(() => {
        const card = document.querySelector(".settings-groups")!.getBoundingClientRect();
        return [...document.querySelectorAll<HTMLElement>(".settings-group[open] > div :is(button, select, a)")].filter((control) => {
          const box = control.getBoundingClientRect();
          if (!box.width) return false;
          if (box.right > card.right || box.left < card.left || control.scrollWidth > control.clientWidth + 1) return true;
          if (control.tagName !== "SELECT") return false;
          // Each choice alone, with nothing holding it back.
          return [...control.querySelectorAll("option")].some((option) => {
            const alone = control.cloneNode() as HTMLElement;
            alone.append(option.cloneNode(true));
            alone.style.cssText = "max-width: none; position: absolute";
            control.after(alone);
            const needs = alone.getBoundingClientRect().width;
            alone.remove();
            return box.width < needs - 1;
          });
        }).map((control) => control.getAttribute("aria-label") ?? control.textContent);
      });
      expect(cut, `${group}, ${lettering}, ${textSize}`).toEqual([]);
    }
  }
});

test("Gym preview shows the selected muscles and opens one exercise at a time", async ({ page }) => {
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  const preview = page.getByRole("region", { name: "Next workout" });
  await expect(preview.getByRole("img", { name: /Chest/ })).toBeVisible();
  await expect(page.locator(".gym-week > span")).toHaveCount(7);
  await expect(page.locator(".gym-week [data-today]")).toHaveCount(1);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/upper.png", scale: "css" });
  const lifts = page.locator(".lift-list");
  await lifts.getByRole("button", { name: /Smith Bench Press/ }).click();
  await expect(lifts.locator(".lift-detail")).toContainText("Chest");
  await lifts.getByRole("button", { name: /Lat Pulldown/ }).click();
  await expect(lifts.locator(".lift-detail")).toHaveCount(1);
  await expect(lifts.locator(".lift-detail")).toContainText("Cable");
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/lift.png", scale: "css" });
  await page.getByRole("button", { name: /^Lower A/ }).first().click();
  await expect(preview.getByRole("img", { name: /Quads/ })).toBeVisible();
  await expect(lifts.locator(".lift-detail")).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => { document.documentElement.dataset.lifeosText = "large"; });
  await expect(preview.getByRole("button", { name: "Start Lower A" })).toBeInViewport();
  expect(await page.locator(".simple-main").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/lower.png", scale: "css" });
});

test("leaving Start before release never starts a workout or hijacks History", async ({ page }) => {
  await page.goto("/?view=utd#gym");
  const start = page.getByRole("button", { name: "Start Upper A" });
  await expect(start).toBeVisible();
  await start.scrollIntoViewIfNeeded();
  const rect = await start.boundingBox();
  if (!rect) throw new Error("Start is missing");
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(2, rect.y);
  await page.mouse.up();
  await page.getByRole("button", { name: /^Past workouts/ }).tap();
  await expect(page.getByRole("searchbox", { name: "Search workout history" })).toBeVisible();
  await page.getByRole("button", { name: "Close Gym" }).tap();
  await expect(start).toBeVisible();
  await expect(page.getByRole("region", { name: "Current workout" })).toHaveCount(0);
});

test("Gym shortcuts allow review between sets without losing the workout", async ({ page }) => {
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  const shortcuts = page.getByRole("navigation", { name: "Gym screens" });
  const nav = page.getByRole("navigation", { name: "Gym navigation" });
  await shortcuts.getByRole("button", { name: "Routines" }).click();
  await expect(nav.getByRole("button", { name: "Routines" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Close Gym" }).click();
  await page.getByRole("button", { name: "Start Upper A", exact: true }).click();
  await page.getByRole("button", { name: "Focus mode" }).click();
  const log = page.locator(".gym-surface_shell");
  await log.getByLabel("Smith Bench Press weight").fill("95");
  await log.getByLabel("Smith Bench Press weight").press("Enter");
  await log.getByRole("button", { name: "Log set 1" }).click();
  await expect(log.getByRole("button", { name: "Log set 2" })).toBeVisible();
  await page.getByRole("button", { name: "Close Gym" }).click();
  await shortcuts.getByRole("button", { name: /^Past workouts/ }).click();
  await expect(log.getByRole("heading", { name: "History", level: 1 })).toBeVisible();
  await nav.getByRole("button", { name: "Progress" }).click();
  await expect(log.getByRole("heading", { name: "Progress", level: 1 })).toBeVisible();
  await nav.getByRole("button", { name: "Resume" }).click();
  await expect(log.getByRole("button", { name: "Log set 2" })).toBeVisible();
  await expect(log.getByRole("button", { name: "Set 1, 95 × 8, done" })).toBeVisible();
});

test("Gym swaps only an unlogged lift for today, supports undo and keeps the routine", async ({ page }) => {
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start Upper A", exact: true }).click();
  await page.getByRole("button", { name: "Focus mode" }).click();
  const log = page.getByRole("region", { name: "Active workout" });
  const more = log.getByRole("button", { name: "More", exact: true });
  const swap = page.getByRole("button", { name: "Swap exercise" });
  const picker = page.getByRole("dialog", { name: "Exercise library" });
  const replace = async () => {
    await more.click();
    await swap.click();
    await expect(picker.getByRole("button", { name: "Chest", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(picker.getByRole("button", { name: /Smith Bench Press/ })).toBeDisabled();
    await expect(picker.getByRole("button", { name: /Lat Pulldown/ })).toHaveCount(0);
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/swap.png", scale: "css" });
    await picker.getByLabel("Search exercises").fill("press incline");
    await picker.getByRole("button", { name: /Incline Dumbbell Press/ }).click();
    await expect(log.getByRole("heading", { name: "Incline Dumbbell Press" })).toBeVisible();
  };
  await log.getByLabel("Smith Bench Press weight").fill("95");
  await log.getByLabel("Smith Bench Press weight").press("Enter");
  await replace();
  await expect(log.getByLabel("Incline Dumbbell Press weight")).not.toHaveValue("95");
  const undo = log.getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect(log.getByLabel("Smith Bench Press weight")).toHaveValue("95");
  await replace();
  await log.getByLabel("Incline Dumbbell Press weight").fill("30");
  await log.getByLabel("Incline Dumbbell Press weight").press("Enter");
  await expect(undo).toHaveCount(0);
  await log.getByRole("button", { name: "Log set 1" }).click();
  await expect(log.getByRole("button", { name: "Log set 2" })).toBeVisible();
  await more.click();
  await expect(page.getByRole("dialog", { name: "Change Incline Dumbbell Press" })).toBeVisible();
  await expect(swap).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Done", exact: true }).click();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Focus mode" }).click();
  await expect(log.getByLabel("Incline Dumbbell Press weight")).toBeVisible();
  await expect(log.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await log.getByRole("button", { name: "Finish early" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Finish workout" }).click();
  await expect(page.locator(".gym-recap")).toBeVisible();
  await page.waitForTimeout(700);
  await page.locator(".gym-recap").getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: /^Upper A/ }).first().click();
  await expect(page.locator(".lift-list")).toContainText("Smith Bench Press");
  await expect(page.locator(".lift-list")).not.toContainText("Incline Dumbbell Press");
});

test("Gym lift history shows completed sets, ignores warm-ups in the trend and preserves edits", async ({ page }) => {
  const routine = { id: "upper-a", name: "Upper A", restSeconds: 90, exerciseIds: ["smith-bench"] };
  const history = [105, 95, 90].map((weight, index) => ({
    id: "log-" + index, routineId: routine.id, name: routine.name, notes: "", restSeconds: 90,
    startedAt: "2026-11-0" + (5 - index) + "T12:00:00Z", endedAt: "2026-11-0" + (5 - index) + "T13:00:00Z",
    exercises: [{ id: "lift-" + index, exerciseId: "smith-bench", name: "Smith Bench Press", notes: "Seat 4",
      sets: [125, weight, 155].map((value, i) => ({ id: "set-" + index + "-" + i, weight: value, reps: 8, rpe: null, type: i === 0 ? "warmup" : "working", completed: i !== 2 })) }],
  }));
  const payload = { version: 1, unit: "lb", routines: [routine], customExercises: [], activeWorkout: null, history, bodyweight: [], location: null };
  await page.route("**/api/personal-state/gym**", route => route.fulfill({ json: { namespace: "gym", payload, revision: 1, updatedAt: "2026-11-05T13:00:00Z" } }));
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await expect(page.locator(".simple-plan").first()).toBeVisible();
  await page.getByRole("button", { name: "Start Upper A", exact: true }).click();
  await page.getByRole("button", { name: "Focus mode" }).click();
  const log = page.getByRole("region", { name: "Active workout" });
  const weight = log.getByLabel("Smith Bench Press weight");
  await weight.fill("85");
  await weight.press("Enter");
  await expect(log.locator(".focus-value").first()).toHaveText("85");
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/focus.png", scale: "css" });
  await log.getByRole("heading").getByRole("button").click();
  const details = page.getByRole("dialog", { name: "Exercise history" });
  await expect(details.locator(".lift-trend span")).toHaveText(["90", "95", "105"]);
  await expect(details.getByRole("listitem")).toHaveCount(3);
  await expect(details).toContainText("105 lb × 8");
  await expect(details).not.toContainText("155");
  await details.getByText("Personal bests by reps").click();
  await expect(details.locator(".gym-contributors")).toContainText("105 lb");
  await expect(details.locator(".gym-contributors")).not.toContainText("125 lb");
  // The modal has its own palette, even when Focus underneath is dark.
  await expect(details.locator(".gym-contributors p").first()).toHaveCSS("color", await details.evaluate(dialog => {
    const sample = document.createElement("span");
    sample.style.color = "var(--text-2)";
    dialog.append(sample);
    const color = getComputedStyle(sample).color;
    sample.remove();
    return color;
  }));
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/history.png", scale: "css" });
  await details.getByRole("button", { name: "Back to workout" }).click();
  await expect(weight).toHaveValue("85");
});

test("Gym landscape controls leave space between the dials, sets and log button", async ({ page }) => {
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start Upper A", exact: true }).click();
  await page.getByRole("button", { name: "Focus mode" }).click();
  await expect(page.locator(".focus-log")).toBeVisible();
  for (const [width, height] of [[667, 375], [844, 390], [320, 568], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.locator(".gym-focus").evaluate(root => {
      const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
      const sets = box(".focus-sets button");
      return box(".focus-title").bottom <= box(".focus-dial button").top + 1
        && box(".focus-dial:last-child button").bottom <= sets.top + 1
        && sets.bottom <= box(".focus-log").top + 1
        && box(".focus-log").bottom <= innerHeight;
    }), { message: `Separate controls at ${width} × ${height}` }).toBe(true);
  }
});

test("Simple Gym keeps every lift in one editable workout and logs sets in any order", async ({ page }) => {
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start Upper A", exact: true }).click();
  const log = page.getByRole("region", { name: "Active workout" });
  const bench = log.getByRole("region", { name: "Smith Bench Press" });
  const row = log.getByRole("region", { name: "Lat Pulldown" });
  await expect(log.locator(".log-lift")).toHaveCount(7);
  await bench.getByLabel("Smith Bench Press set 1 weight").fill("95");
  await expect(bench.getByLabel("Smith Bench Press set 2 weight")).toHaveValue("95");
  await bench.getByRole("button", { name: "Log set 1" }).click();
  await expect(bench.getByRole("button", { name: "Undo set 1" })).toBeVisible();
  await expect(log.locator(".log-rest")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/workout.png", scale: "css" });
  await row.getByLabel("Lat Pulldown set 2 weight").fill("80");
  await row.getByRole("button", { name: "Log set 2" }).click();
  await expect(log.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
  await row.getByRole("button", { name: "Add set" }).click();
  await expect(row.getByLabel("Lat Pulldown set 4 reps")).toBeVisible();
  await log.getByRole("button", { name: "Focus mode" }).click();
  await expect(log.getByRole("heading", { name: "Lat Pulldown" })).toBeVisible();
  await log.getByRole("button", { name: "Workout list" }).click();
  await expect(bench.getByLabel("Smith Bench Press set 1 weight")).toHaveValue("95");
  await row.getByRole("button", { name: "Undo set 2" }).click();
  await expect(log.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await log.getByRole("button", { name: "Close Gym" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(bench.getByRole("button", { name: "Undo set 1" })).toBeVisible();
  for (const [width, height] of [[320, 568], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => log.evaluate(node => [...node.querySelectorAll(".log-line,.log-tools,.log-scroll")].every(line => line.scrollWidth <= line.clientWidth + 1))).toBe(true);
  }
});

test("Gym calculator inserts lighter sets and the training report counts only working sets", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start Upper A", exact: true }).click();
  const bench = page.getByRole("region", { name: "Smith Bench Press" });
  await bench.getByLabel("Smith Bench Press set 1 weight").fill("100");
  await bench.getByLabel("Options for Smith Bench Press").click();
  const sheet = page.getByRole("dialog", { name: "Change Smith Bench Press" });
  await sheet.getByText("Warm-up calculator").click();
  await sheet.getByRole("button", { name: "Quick" }).click();
  await expect(sheet).toContainText("50 lb × 6");
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/warmup.png", scale: "css" });
  await sheet.getByRole("button", { name: "Add 2 warm-up sets" }).click();
  await expect(bench.getByLabel("Smith Bench Press set 3 weight")).toHaveValue("100");
  await bench.getByRole("button", { name: "Log set 1" }).click();
  await bench.getByRole("button", { name: "Log set 3" }).click();
  await bench.getByLabel("Smith Bench Press set 3 options").click();
  await sheet.getByLabel("Effort (RPE)").selectOption("8");
  await sheet.getByRole("button", { name: "Done", exact: true }).click();
  await bench.getByLabel("Smith Bench Press set 3 options").click();
  await expect(sheet.getByLabel("Effort (RPE)")).toHaveValue("8");
  await sheet.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Finish workout" }).click();
  await expect(page.locator(".gym-recap")).toBeVisible();
  await page.waitForTimeout(700);
  await page.locator(".gym-recap").getByRole("button", { name: "Done" }).click();
  await page.getByRole("navigation", { name: "Gym screens" }).getByRole("button", { name: "Progress" }).click();
  const report = page.getByRole("region", { name: "Training report" });
  await expect(report).toContainText("800");
  await report.getByRole("button", { name: /Chest.*1/ }).click();
  await expect(report).toContainText("Smith Bench Press");
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/report.png", scale: "css" });
  await report.getByRole("button", { name: "All time" }).click();
  await expect(report.getByRole("button", { name: /Chest.*1/ })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await expect.poll(() => report.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
});

test("Gym remembers each machine's weights and snaps the dial without changing entered sets", async ({ page }) => {
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start Upper A", exact: true }).click();
  const bench = page.getByRole("region", { name: "Smith Bench Press" });
  const weight = bench.getByLabel("Smith Bench Press set 1 weight");
  await weight.fill("100");
  await bench.getByLabel("Options for Smith Bench Press").click();
  const dialog = page.getByRole("dialog", { name: "Change Smith Bench Press" });
  await dialog.getByText("Warm-up calculator", { exact: false }).click();
  await dialog.getByLabel("Minimum (lb)").fill("15");
  const step = dialog.getByLabel("Step (lb)");
  await step.fill("0");
  await expect(dialog.getByText("Remember for this lift")).toBeDisabled();
  await step.fill("10");
  await dialog.getByText("Remember for this lift").click();
  await expect(dialog.getByText("Reset saved weights")).toBeVisible();
  await expect(dialog).toContainText("45 lb × 8");
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/equipment.png", scale: "css" });
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(weight).toHaveValue("100");
  await page.reload({ waitUntil: "networkidle" });
  if (await page.getByRole("button", { name: "Continue", exact: true }).isVisible()) {
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  }
  await page.getByRole("button", { name: "Focus mode" }).click();
  await page.getByRole("button", { name: "More weight" }).click();
  await expect(page.getByLabel("Smith Bench Press weight")).toHaveValue("105");
  await page.getByRole("button", { name: "More weight" }).click();
  await expect(page.getByLabel("Smith Bench Press weight")).toHaveValue("115");
  await page.getByRole("button", { name: "Workout list" }).click();
  await bench.getByLabel("Options for Smith Bench Press").click();
  await dialog.getByText("Warm-up calculator", { exact: false }).click();
  await expect(step).toHaveValue("10");
  await dialog.getByText("Reset saved weights").click();
  await expect(step).toHaveValue("5");
});

test("Gym uses saved steps for both the preview and the next workout", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("lifeos.profile-state.josh.v1:lifeos.gym.native-prefs.v1", JSON.stringify({
      equipment: { "lb:smith-bench": { minimum: 0, step: 10 }, "lb:lat-pulldown": { minimum: 0, step: 0 } },
    }));
  });
  const routine = { id: "upper-a", name: "Upper A", restSeconds: 90, exerciseIds: ["smith-bench", "lat-pulldown"] };
  const now = new Date().toISOString();
  const history = [{ id: "previous", routineId: routine.id, name: routine.name, notes: "", restSeconds: 90,
    startedAt: now, endedAt: now, exercises: routine.exerciseIds.map((exerciseId, i) => ({
      id: "lift-" + i, exerciseId, name: i ? "Lat Pulldown" : "Smith Bench Press", notes: "",
      sets: [{ id: "set-" + i, weight: 100, reps: 12, rpe: null, completed: true }],
    })) }];
  const payload = { version: 1, unit: "lb", routines: [routine], customExercises: [], activeWorkout: null, history, bodyweight: [], location: null };
  await page.route("**/api/personal-state/gym**", route => route.fulfill({ json: { namespace: "gym", payload, revision: 1, updatedAt: now } }));
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await expect(page.locator(".simple-plan").first()).toContainText("110 lb");
  await page.getByRole("button", { name: "Start Upper A", exact: true }).click();
  await expect(page.getByLabel("Smith Bench Press set 1 weight")).toHaveValue("110");
  await expect(page.getByLabel("Lat Pulldown set 1 weight")).toHaveValue("105");
  await page.getByRole("button", { name: /Copy last .* to Smith Bench Press set 1/ }).click();
  await expect(page.getByLabel("Smith Bench Press set 1 weight")).toHaveValue("100");
  await expect(page.getByLabel("Smith Bench Press set 1 reps")).toHaveValue("12");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  await page.getByRole("button", { name: "Undo copy for Smith Bench Press set 1" }).click();
  await expect(page.getByLabel("Smith Bench Press set 1 weight")).toHaveValue("110");
  await expect(page.getByLabel("Lat Pulldown set 1 weight")).toHaveValue("105");
});

test("Gym filters swaps by equipment and keeps other moves available", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start Upper A", exact: true }).click();
  const log = page.getByRole("region", { name: "Active workout" });
  await log.getByLabel("Options for Lat Pulldown").click();
  await page.getByRole("button", { name: "Swap exercise" }).click();
  const picker = page.getByRole("dialog", { name: "Exercise library" });
  const gear = picker.getByLabel("Equipment", { exact: true });
  await gear.selectOption("Machine");
  const choices = picker.locator('[class*="exerciseLibrary"] > button');
  await expect(choices.first()).toContainText("Similar movement");
  await expect(choices.last()).toContainText("Chest-Supported Row");
  await expect(picker.getByRole("button", { name: /Seated Cable Row/ })).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/gear.png", scale: "css" });
  await picker.getByLabel("Search exercises").fill("dumbbell");
  await picker.getByRole("button", { name: "Show all equipment" }).click();
  await expect(gear).toHaveValue("");
  await expect(choices.first()).toContainText("One-arm Dumbbell Row");
  await picker.getByLabel("Search exercises").fill("");
  await gear.selectOption("Machine");
  await page.setViewportSize({ width: 320, height: 568 });
  await expect.poll(() => picker.evaluate(n => n.scrollWidth <= n.clientWidth + 1)).toBe(true);
  await picker.getByRole("button", { name: /Machine Pulldown/ }).click();
  await expect(log.getByRole("region", { name: "Machine Pulldown", exact: true })).toBeVisible();
});

test("Gym setup previews changes, saves the rotation and keeps the original workouts", async ({ page }) => {
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  const setup = page.getByRole("button", { name: "Set up Gym" });
  const dialog = page.getByRole("dialog");
  const choose = async () => {
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/intro.png", scale: "css" });
    await setup.click();
    await dialog.getByRole("button", { name: /3 days/ }).click();
    await dialog.getByRole("button", { name: "kg" }).click();
    if (process.env.SHOTS && page.viewportSize()!.width > 320) await page.screenshot({ path: process.env.SHOTS + "/plan.png", scale: "css" });
    await dialog.getByText("Preview plan").click();
    await expect(dialog.getByRole("heading", { name: "Push", exact: true })).toBeVisible();
  };
  await choose();
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/preview.png", scale: "css" });
  await dialog.getByText("Back", { exact: true }).click();
  await expect(dialog.getByText("kg", { exact: true })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByLabel("Close setup").click();
  await expect(page.getByLabel("Start Upper A")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await choose();
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await dialog.getByText("Save plan").click();
  await expect(page.getByLabel("Start Push")).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "My plan" }).click();
  await expect(dialog.getByText("kg", { exact: true })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByText(/Flexible/).click();
  await dialog.getByText("Preview plan").click();
  await expect(dialog.getByText(/Upper A.*Push/)).toBeVisible();
  await dialog.getByLabel("Close setup").click();
  await page.getByLabel("Start Push").click();
  await expect(page.locator(".log-labels").first()).toContainText("kg");
});

test("Gym builds a two-day dumbbell plan, remembers it and starts the previewed workout", async ({ page }) => {
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Set up Gym" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Build my plan").click();
  await dialog.getByText("2 days").click();
  await dialog.getByText("Get stronger").click();
  await dialog.getByText("Dumbbells + bench").click();
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/builder.png", scale: "css" });
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await dialog.getByText("Preview plan").click();
  await expect(dialog.getByText("Dumbbell Bench Press")).toBeVisible();
  await expect(dialog.getByText("2 × 6–8").first()).toBeVisible();
  await dialog.getByText(/Full body B ·/).click();
  await expect(dialog.getByText("Walking Lunge", { exact: true })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/review.png", scale: "css" });
  await dialog.getByText("Save plan").click();
  await expect(page.getByLabel("Start Full body A")).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "My plan" }).click();
  await expect(dialog.getByText("2 days")).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByText("Dumbbells + bench")).toHaveAttribute("aria-pressed", "true");
  await dialog.getByLabel("Close setup").click();
  await page.getByLabel("Start Full body A").click();
  await expect(page.getByLabel("Dumbbell Bench Press set 2 reps")).toHaveValue("6");
  await expect(page.getByLabel("Dumbbell Bench Press set 3 reps")).toHaveCount(0);
});

test("Gym follows open sets, jumps on request and resumes the next lift in Focus", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await page.getByLabel("Start Upper A", { exact: true }).click();
  const log = page.getByRole("region", { name: "Active workout" });
  const bench = log.getByRole("region", { name: "Smith Bench Press" });
  const next = log.locator(".log-next");
  await bench.getByLabel("Smith Bench Press set 1 weight").fill("95");
  await bench.getByRole("button", { name: "Log set 1" }).click();
  await expect(next).toContainText("Set 2 of 3");
  await expect(next).toContainText("95 lb");
  await expect(next).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(next).toBeHidden();
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(next).toBeVisible();
  await bench.getByRole("button", { name: "Log set 2" }).click();
  await bench.getByRole("button", { name: "Log set 3" }).click();
  await expect(next).toContainText("Lat Pulldown");
  await next.click();
  await expect(log.locator("[data-next] .log-check")).toBeFocused();
  await expect(log.locator("[data-next]")).toBeInViewport();
  await expect(log.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "3");
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/next.png", scale: "css" });
  await log.getByRole("button", { name: "Focus mode" }).click();
  await expect(log.getByRole("heading", { name: "Lat Pulldown" })).toBeVisible();
  await expect(log.locator(".log-rest")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/focus.png", scale: "css" });
  await log.getByLabel("Workout list").click();
  await log.getByLabel("Close Gym").click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(log.locator("[data-next]")).toBeInViewport();
  await expect(next).toContainText("Lat Pulldown");
});

test("Gym recap shows logged muscles, an expandable target and the next workout", async ({ page }) => {
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await page.getByLabel("Start Upper A", { exact: true }).click();
  const bench = page.getByRole("region", { name: "Smith Bench Press" });
  await bench.getByLabel("Smith Bench Press set 1 weight").fill("100");
  for (let i = 1; i <= 3; i++) {
    await bench.getByLabel("Smith Bench Press set " + i + " reps").fill("12");
    await bench.getByRole("button", { name: "Log set " + i }).click();
  }
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Finish workout" }).click();
  const recap = page.locator(".gym-recap");
  const target = recap.getByRole("region", { name: "Next time" });
  await expect(recap.getByRole("img", { name: "Target muscles: Chest", exact: true })).toBeVisible();
  await expect(target.locator("summary")).toHaveCount(1);
  await expect(target).toContainText("105 lb × 8");
  await expect(recap.locator(".recap-upcoming")).toContainText("Lower A");
  await page.waitForTimeout(1600);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/recap.png", scale: "css" });
  await target.locator("summary").click();
  await expect(target.getByRole("listitem")).toHaveCount(3);
  await expect(target).toContainText("Up 5 lb");
  for (const [width, height] of [[320, 568], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect(recap.getByText("Undo finish")).toBeInViewport();
    await expect(recap.getByText("Done", { exact: true })).toBeInViewport();
    await expect.poll(() => recap.locator(".recap-body").evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  }
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/detail.png", scale: "css" });
  await recap.getByText("Undo finish").click();
  await expect(bench.getByLabel("Smith Bench Press set 3 weight")).toHaveValue("100");
});

test("Gym guides show matching positions in preview, list and Focus without changing a set", async ({ page }) => {
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  const preview = page.getByRole("region", { name: "Exercise preview" });
  await preview.getByRole("button", { name: /Smith Bench Press/ }).click();
  await expect(preview.locator(".form-frames div svg")).toHaveCount(2);
  await expect(preview.locator(".gym-form")).toContainText("safety stops");
  await expect(preview.getByRole("link", { name: /View demo/ })).toHaveAttribute("href", "https://www.strengthlog.com/smith-machine-bench-press/");
  await preview.getByRole("button", { name: /Lat Pulldown/ }).click();
  await expect(preview.locator(".gym-form")).toContainText("thighs");
  await page.getByLabel("Start Upper A", { exact: true }).click();
  const log = page.getByRole("region", { name: "Active workout" });
  const bench = log.getByRole("region", { name: "Smith Bench Press" });
  await bench.getByLabel("Smith Bench Press set 1 weight").fill("95");
  await bench.getByRole("button", { name: /Smith Bench Press/ }).first().click();
  const sheet = page.getByRole("dialog", { name: "Exercise history" });
  await sheet.getByText("How to do it").click();
  await expect(sheet.locator(".form-frames")).toBeVisible();
  await expect(sheet.locator(".gym-form")).toContainText("safety stops");
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/bench.png", scale: "css" });
  await sheet.getByText("Back to workout").click();
  await expect(bench.getByLabel("Smith Bench Press set 1 weight")).toHaveValue("95");
  await log.getByText("Focus mode").click();
  await log.getByLabel("Next exercise").click();
  await log.getByRole("heading").getByRole("button").click();
  await sheet.getByText("How to do it").click();
  await expect(sheet.locator(".gym-form")).toContainText("thighs");
  await page.setViewportSize({ width: 320, height: 568 });
  await expect.poll(() => sheet.evaluate(n => n.scrollWidth <= n.clientWidth + 1)).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/lat.png", scale: "css" });
  await sheet.getByText("Back to workout").click();
  await expect(log.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
});

test("Gym builds a bar from pairs and only applies it on Use", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  await page.getByLabel("Start Upper A", { exact: true }).click();
  const weight = page.getByLabel("Smith Bench Press set 1 weight");
  await weight.fill("135");
  const sheet = page.getByRole("dialog", { name: "Plate calculator" });
  const open = async () => {
    await page.getByLabel("Smith Bench Press set 1 options").click();
    await page.getByRole("button", { name: "Plate calculator" }).click();
    await expect(sheet).toBeVisible();
  };
  await open();
  await sheet.getByRole("button", { name: "Clear plates" }).click();
  const add = (size: number) => sheet.getByRole("button", { name: `Add ${size} lb per side` }).click();
  await add(25);
  await add(25);
  await add(5);
  await expect(sheet.getByText("2 × 25")).toBeVisible();
  await expect(sheet.getByText("155 lb total", { exact: false })).toBeVisible();
  await expect.poll(() => sheet.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/plates.png", scale: "css" });
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(weight).toHaveValue("135");
  await open();
  await sheet.getByLabel("Total", { exact: true }).fill("158");
  await sheet.getByRole("button", { name: "160 lb", exact: true }).click();
  await expect(sheet.getByLabel("Total", { exact: true })).toHaveValue("160");
  await sheet.getByRole("button", { name: "Use 160 lb" }).click();
  await expect(weight).toHaveValue("160");
  await expect(page.getByLabel("Smith Bench Press set 2 weight")).toHaveValue("160");
  await expect(page.getByRole("progressbar", { name: "Workout progress" })).toHaveAttribute("aria-valuenow", "0");
});
