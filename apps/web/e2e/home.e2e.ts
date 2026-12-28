import { expect, expectTodoSaved, openTaskLists, savePreferences, startInApp, test, uniqueTitle } from "./fixtures";

/** Home and the keyboard: what a computer gets that a phone doesn't. */
test.describe("Home on a computer", () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

  test("a fresh launch opens Home, and its cards act on the real lists", async ({ page }) => {
    const title = uniqueTitle("Print lab report");
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /^Good .*, Josh$/ })).toBeVisible();
    const todo = page.getByRole("region", { name: "To Do", exact: true });
    await todo.getByLabel("Add a task").fill(title);
    await todo.getByLabel("Add a task").press("Enter");
    await expect(todo.getByRole("button", { name: `Complete ${title}` })).toBeVisible();

    await page.locator(".sidebar").getByRole("button", { name: "To Do", exact: true }).click();
    await openTaskLists(page);
    await expect(page.locator('[data-lifeos-task-row="true"]', { hasText: title })).toBeVisible();
    await expectTodoSaved(page);
    await page.locator(".sidebar").getByRole("button", { name: "Home", exact: true }).click();
    await todo.getByRole("button", { name: `Complete ${title}` }).click();
    await expect(todo.getByRole("button", { name: `Complete ${title}` })).toHaveCount(0);

    await page.getByRole("region", { name: "Next workout" }).getByRole("button", { name: /^Start / }).click();
    await expect(page.getByRole("region", { name: "Active workout" })).toBeVisible();
  });

  test("cards can be dragged, widened, removed and added, and stay that way", async ({ page }) => {
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    const order = () => page.locator(".home-card").evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.card));
    await expect.poll(order).toEqual(["todo", "chores", "gym", "calendar", "dining", "tide"]);
    await page.getByRole("button", { name: "Customize" }).click();
    await page.locator('[data-card="gym"]').dragTo(page.locator('[data-card="todo"]'));
    await expect.poll(order).toEqual(["gym", "todo", "chores", "calendar", "dining", "tide"]);

    await page.getByRole("button", { name: "More for Tide" }).click();
    await page.getByRole("button", { name: "Remove from Home" }).click();
    await page.getByRole("button", { name: "More for To Do" }).click();
    await page.getByRole("button", { name: "Make wide" }).click();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.reload({ waitUntil: "networkidle" });
    await expect.poll(order).toEqual(["gym", "todo", "chores", "calendar", "dining"]);
    await expect(page.locator('[data-card="todo"]')).toHaveAttribute("data-wide", "true");
    await page.getByRole("button", { name: "Customize" }).click();
    await page.getByRole("button", { name: "Add Tide" }).click();
    await expect.poll(order).toContain("tide");
  });

  test("a dragged card settles in one place under the pointer and is saved when it is let go", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Customize" }).click();
    const cards = () => page.locator(".home-card").evaluateAll((all) => all.map((card) => { const { x, y } = card.getBoundingClientRect(); return { card: (card as HTMLElement).dataset.card, x, y }; })
      .sort((left, right) => left.y - right.y || left.x - right.x).map(({ card }) => card).join());
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("lifeos.profile-state.josh.v1:lifeos.preferences") ?? "{}").homeCards?.join());
    const before = await saved();
    // Dining Hall West is wide, so moving it moves everything around it.
    const [from, to] = [(await page.locator('[data-card="dining"]').boundingBox())!, (await page.locator('[data-card="chores"]').boundingBox())!];
    const [x, y] = [to.x + to.width / 2, to.y + to.height / 2];
    await page.mouse.move(from.x + 60, from.y + 30);
    await page.mouse.down();
    const seen = [await cards()];
    const look = async () => { await page.waitForTimeout(25); const now = await cards(); if (now !== seen.at(-1)) seen.push(now); };
    for (let step = 1; step <= 40; step++) { await page.mouse.move(from.x + 60 + (x - from.x - 60) * step / 40, from.y + 30 + (y - from.y - 30) * step / 40); await look(); }
    // Each order comes once: the cards never go back and forth.
    expect(new Set(seen).size).toBe(seen.length);
    const settled = seen.length;
    for (let step = 0; step < 20; step++) { await page.mouse.move(x + step % 2 * 4, y + step % 3); await look(); }
    expect(seen).toHaveLength(settled);
    expect(await saved()).toBe(before);
    await page.mouse.up();
    await expect.poll(saved).not.toBe(before);
    const order = await saved();
    expect(order.split(",").indexOf("dining")).toBeLessThan(4);
    await page.reload({ waitUntil: "networkidle" });
    await expect.poll(() => page.locator(".home-card").evaluateAll((all) => all.map((card) => (card as HTMLElement).dataset.card).join())).toBe(order);
  });

  test("cards of different heights pack without holes, also after the window changes size", async ({ page }) => {
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    /** The space under each card down to the next one that shares its columns. */
    const gaps = () => page.locator(".home-card").evaluateAll((all) => {
      const boxes = all.map((card) => card.getBoundingClientRect());
      return boxes.flatMap((card) => {
        const under = boxes.filter((other) => other !== card && other.left < card.right && card.left < other.right && other.top > card.top);
        // A wide card waits for the taller of the two above it.
        return under.length ? [Math.round(Math.min(...under.map((other) => Math.min(...boxes.filter((above) => above !== other && above.left < other.right && other.left < above.right && above.top < other.top).map((above) => other.top - above.bottom)))))] : [];
      });
    });
    for (const width of [1440, 1024, 768, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(async () => { const found = await gaps(); return found.length > 0 && found.every((gap) => Math.abs(gap - 16) <= 1); }, { message: `gaps at ${width}` }).toBe(true);
    }
  });

  test("Coming up leaves out what is Not for me on Events", async ({ page }) => {
    const start = new Date(Date.now() + 26 * 3_600_000);
    const event = (id: string, title: string) => ({ externalId: `e2e:${id}`, title, start: start.toISOString(), end: new Date(start.getTime() + 7_200_000).toISOString(), allDay: false, venue: "Legacy Hall", miles: 8, url: `https://example.com/${id}`, sourceIds: ["visit-plano"], cost: "Free" });
    await page.route("**/api/events/dallas", (route) => route.fulfill({ json: { events: [event("trivia", "E2E Movie Trivia Night"), event("comic", "E2E Stand-up Comedy")] } }));
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    const coming = page.getByRole("region", { name: "Coming up" });
    await expect(coming.getByRole("link")).toHaveCount(2);
    await page.locator(".sidebar").getByRole("button", { name: "Events", exact: true }).click();
    await page.locator(".events-view").getByRole("button", { name: /E2E Movie Trivia Night/ }).click({ button: "right" });
    await page.getByRole("button", { name: "Not for me" }).click();
    await page.locator(".sidebar").getByRole("button", { name: "Home", exact: true }).click();
    await expect(coming.getByRole("link")).toHaveCount(1);
    await expect(coming).toContainText("E2E Stand-up Comedy");
  });

  test("Your chores has your private ones too, marked as yours alone", async ({ page, browser }) => {
    const title = uniqueTitle("Water my plant");
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    const card = page.locator('[data-card="chores"]');
    await card.getByRole("button", { name: "Add a chore" }).click();
    const form = page.getByRole("dialog", { name: "Add a chore" });
    await form.getByLabel("Chore name").fill(title);
    await form.getByRole("button", { name: "Just me" }).click();
    await form.getByRole("button", { name: "Add", exact: true }).click();
    const mine = card.getByRole("region", { name: "Just you" }).getByRole("button", { name: title, exact: true });
    await expect(mine).toHaveAttribute("aria-pressed", "false");
    await mine.click();
    await expect(mine).toHaveAttribute("aria-pressed", "true");
    // The same chore on its own screen.
    await page.locator(".sidebar").getByRole("button", { name: "Chores", exact: true }).click();
    await expect(page.locator(".simple-screen").getByRole("region", { name: "Just you" }).getByRole("button", { name: title, exact: true })).toHaveAttribute("aria-pressed", "true");
    // A roommate's Home knows nothing of it.
    const other = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await other.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "joel"));
    await startInApp(other);
    await other.goto(page.url().replace(/view=\w+/, "view=home"), { waitUntil: "networkidle" });
    await expect(other.locator('[data-card="chores"] .simple-row').first()).toBeVisible();
    await expect(other.getByText(title)).toHaveCount(0);
    await other.close();
  });

  test("number keys and Ctrl+K go places and add tasks, but never while typing", async ({ page }) => {
    const title = uniqueTitle("3 email professor");
    await page.goto("/?view=home", { waitUntil: "networkidle" });
    await page.keyboard.press("4");
    await expect(page.getByRole("heading", { name: "Chores", level: 1 })).toBeVisible();
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Go to or add" });
    await palette.getByRole("combobox").fill("din");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Dining", level: 1 })).toBeVisible();
    await page.keyboard.press("1");
    const todo = page.getByRole("region", { name: "To Do", exact: true });
    // The 3 in the title must not switch to Gym.
    await page.keyboard.press("Control+k");
    await page.keyboard.type(title);
    await page.keyboard.press("Enter");
    await expect(palette).toHaveCount(0);
    await expect(todo.getByRole("button", { name: `Complete ${title}` })).toBeVisible();
  });
});

test("Home keeps Customize on a narrow phone with larger text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await savePreferences(page, { textSize: "large" });
  await page.goto("/?view=home");
  await expect(page.getByRole("button", { name: "Customize", exact: true })).toBeInViewport({ ratio: 1 });
});

test("phone search opens a task from another screen and finds Dining by meal", async ({ page }) => {
  const title = uniqueTitle("Submit circuits report");
  await page.goto("/?view=roommates", { waitUntil: "networkidle" });
  const search = async () => {
    await page.getByRole("button", { name: /Profile and more/ }).first().click();
    await page.getByRole("button", { name: "Search Pod" }).click();
    const field = page.getByRole("combobox", { name: "Go to or add" });
    await expect(field).toBeFocused();
    return field;
  };
  await (await search()).fill(title);
  await page.getByRole("option", { name: /Add task/ }).click();
  await expect(page.getByRole("dialog", { name: "Go to or add" })).toHaveCount(0);
  const input = await search();
  await input.fill("lunch");
  await expect(page.getByRole("option", { name: /Dining/ })).toBeVisible();
  await input.fill("report CIRCUITS");
  await page.getByRole("option", { name: title }).click();
  await expect(page.getByRole("dialog", { name: "Task", exact: true }).getByLabel("Title")).toHaveValue(title);
});
