import { expect, openDockTab, test, uniqueTitle } from "./fixtures";

test.describe("My Calendar on iPhone", () => {
  test("creates an event from the floating + through review and save, and keeps it after a reload", async ({ page }) => {
    const title = uniqueTitle("E2E lunch");
    // A fresh profile applies its first-launch seed right after load; a preview
    // made before that settles is correctly rejected as stale, so let it finish.
    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "My calendar", exact: true }).click();
    await expect(page.getByRole("button", { name: "Schedule", exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Add calendar event" }).click();
    const editor = page.getByRole("dialog");
    await editor.getByLabel("Title").fill(title);
    await editor.getByLabel("Starts").fill("12:00");
    await editor.getByLabel("Ends").fill("13:00");
    await editor.getByRole("button", { name: "Review event" }).click();
    // The review step shows the change before anything is saved.
    await expect(editor.getByRole("button", { name: "Edit details" })).toBeVisible();
    await editor.getByRole("button", { name: "Save event" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const saved = page.getByText(title, { exact: true }).filter({ visible: true });
    await expect(saved).toHaveCount(1);

    // Saved to the Worker, not only to this tab.
    await page.reload();
    await expect(page.getByText(title, { exact: true }).filter({ visible: true })).toHaveCount(1);
  });

  test("shows the floating + only on calendar destinations", async ({ page }) => {
    await page.goto("/");
    const add = page.getByRole("button", { name: "Add calendar event" });
    await expect(add).toBeVisible();
    for (const tab of ["To Do", "Dining", "More"] as const) {
      await openDockTab(page, tab);
      await expect(add).toBeHidden();
    }
    await openDockTab(page, "Upcoming");
    await expect(add).toBeVisible();
  });
});
