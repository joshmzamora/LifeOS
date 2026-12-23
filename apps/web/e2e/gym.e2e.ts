import { DETAILED, expect, openDockTab, savePreferences, test } from "./fixtures";

test.describe("Gym on iPhone", () => {
  test.beforeEach(({ page }) => savePreferences(page, DETAILED));

  test("chooses PPL, previews the targets and starts the saved split", async ({ page }) => {
    await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
    const picker = page.getByRole("group", { name: "Workout split" });
    await picker.getByRole("button", { name: "PPL" }).click();
    const days = page.locator(".rcw-plan-grid article");
    await expect(days.locator("h3")).toHaveText(["Push", "Pull", "Legs/Abs"]);
    await days.first().getByText("View exercises").click();
    await expect(days.first().getByRole("listitem")).toHaveCount(6);
    await expect(days.first().getByText("3 × 5–7")).toBeVisible();
    await page.reload({ waitUntil: "networkidle" });
    await expect(picker.getByRole("button", { name: "PPL" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Workout log" }).click();
    const log = page.locator(".gym-surface_shell");
    await log.getByRole("button", { name: "Upper / Lower", exact: true }).click();
    await expect(log.getByRole("button", { name: "Start Upper A workout" })).toBeVisible();
    await log.getByRole("button", { name: "PPL", exact: true }).click();
    await log.getByRole("button", { name: "Start Push workout" }).click();
    await expect(page.getByLabel("Bench Press weight", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Set 3, / })).toBeVisible();
  });

  test("logs a set in a routine workout and finds it in History", async ({ page }) => {
    await page.goto("/");
    await openDockTab(page, "Gym");
    await expect(page).toHaveURL(/view=utd#gym/);

    const first = page.locator(".rcw-plan-grid article").first();
    await expect(first).toHaveAttribute("data-next", "true");
    await first.getByText("View exercises").click();
    await expect(first.getByRole("listitem").first()).toBeVisible();
    await expect(page.locator(".gym-surface_shell")).toHaveCount(0);
    await first.getByText("View exercises").click();
    await page.getByRole("button", { name: "Workout log" }).click();
    await page.getByRole("button", { name: "Start Upper A workout" }).click();

    // The full-screen workout hides the LifeOS dock.
    await expect(page.locator(".mobile-nav-wrap")).toBeHidden();

    const log = page.getByRole("region", { name: "Active workout" });
    await log.getByLabel("Smith Bench Press weight").fill("95");
    await log.getByLabel("Smith Bench Press reps").fill("8");
    await log.getByRole("button", { name: "Log set 1" }).click();
    await expect(log.getByRole("progressbar", { name: "Workout progress" })).toHaveAttribute("aria-valuenow", "1");

    // The machine is taken: do another one first.
    await log.getByRole("button", { name: "Do another" }).click();
    const all = page.getByRole("dialog", { name: "Your workout" });
    await all.getByRole("button", { name: /Lat Pulldown/ }).first().click();
    await expect(log.getByRole("heading", { name: "Lat Pulldown" })).toBeVisible();
    await log.getByLabel("Lat Pulldown weight").fill("100");
    await log.getByLabel("Lat Pulldown weight").press("Enter");
    const total = await log.getByRole("button", { name: /^Set \d/ }).count();
    for (let set = 1; set <= total; set++) {
      await log.getByRole("button", { name: `Log set ${set}` }).click();
      await page.waitForTimeout(550);
    }
    // Out of order, it asks, and what was skipped comes first.
    const next = page.getByRole("dialog", { name: "What’s next?" });
    await expect(next.getByRole("listitem").first()).toContainText("Skipped earlier");
    await next.getByRole("button", { name: /Smith Bench Press/ }).click();
    await expect(log.getByRole("heading", { name: "Smith Bench Press" })).toBeVisible();

    // The rest of what can be changed is under More.
    await log.getByRole("button", { name: "More", exact: true }).click();
    const more = page.getByRole("dialog", { name: "Change Smith Bench Press" });
    await more.getByRole("button", { name: "Warm-up" }).click();
    await more.getByLabel("Notes for Smith Bench Press").fill("Bar on notch 6");
    await more.getByRole("button", { name: "Done", exact: true }).click();
    await expect(log).toContainText("Bar on notch 6");

    // Finishing with sets left asks first, in the app's own sheet.
    await page.getByRole("button", { name: "Finish early" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Finish workout?" });
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toHaveCount(0);
    await page.getByRole("button", { name: "Finish early" }).click();
    await confirm.getByRole("button", { name: "Finish workout" }).click();
    await expect(page.locator(".gym-recap")).toContainText("That’s done.");
    await page.waitForTimeout(700); // A tap right away is ignored: it was meant for the button before.
    await page.locator(".gym-recap").getByRole("button", { name: "Done" }).click();

    await page.getByRole("button", { name: "History", exact: true }).click();
    const entry = page.locator(".gym-surface_historySummary", { hasText: "Upper A" }).filter({ visible: true });
    await expect(entry).toHaveCount(1);

    // The finished workout survives a reload (persisted, not only in memory).
    await page.reload();
    await page.getByRole("button", { name: "Workout log" }).click();
    await page.getByRole("button", { name: "History", exact: true }).click();
    await expect(page.locator(".gym-surface_historySummary", { hasText: "Upper A" }).filter({ visible: true })).toHaveCount(1);
  });
});
