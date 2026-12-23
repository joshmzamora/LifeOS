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
    await expect(page.getByLabel("Bench Press set 3 weight", { exact: true })).toBeVisible();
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

    await page.getByLabel("Smith Bench Press set 1 weight").fill("95");
    await page.getByLabel("Smith Bench Press set 1 reps").fill("8");
    await page.getByRole("button", { name: "Smith Bench Press, set 1: complete set" }).click();
    const completed = page.getByRole("button", { name: "Smith Bench Press, set 1: mark incomplete" });
    await expect(completed).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(/1 \/ \d+ sets/)).toBeVisible();

    await page.getByText("Jump to exercise").click();
    const jump = page.locator(".gym-jump");
    await expect(jump.getByRole("button").first()).toContainText("1/1 sets");
    await jump.getByRole("button", { name: /Lat Pulldown/ }).click();
    await expect(jump).not.toHaveAttribute("open");
    await expect(page.getByLabel("Lat Pulldown set 1 weight")).toBeInViewport();

    // Finishing with sets left asks first, in the app's own sheet.
    await page.getByRole("button", { name: /^Finish workout/ }).filter({ visible: true }).click();
    const confirm = page.getByRole("alertdialog", { name: "Finish workout?" });
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(confirm).toHaveCount(0);
    await page.getByRole("button", { name: /^Finish workout/ }).filter({ visible: true }).click();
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
