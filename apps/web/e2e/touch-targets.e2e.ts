import type { Page } from "@playwright/test";
import { DETAILED, expect, hold, openDockTab, savePreferences, test } from "./fixtures";

/**
 * Every visible, enabled control on the main phone screens must have at least
 * a 44x44 CSS px hit area. Hit-testing from the control's centre (rather than
 * reading its box) also counts deliberate extensions such as a ::after touch
 * row around a 40px capsule, and ignores controls hidden in closed <details>
 * or covered by another layer.
 *
 * Replaces the CSS-string "44px" contract tests, which passed as long as the
 * text `min-height: 44px` appeared anywhere in the stylesheet.
 */
async function undersizedTargets(page: Page): Promise<string[]> {
  // Let entry transitions settle so boxes are final.
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const MIN = 44;
    const reach = MIN / 2 - 0.5;
    const controls = 'button, [role="button"], [role="tab"], [role="switch"], a[href], summary, select, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])';
    const hits = (element: Element, x: number, y: number) => {
      // Past the screen edge the edge itself is the target.
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return true;
      const hit = document.elementFromPoint(x, y);
      // A row partly scrolled under the dock, a toast or the scroller's edge is reachable once scrolled.
      if (hit?.closest(".mobile-nav-wrap, .lifeos-toast") && !element.closest(".mobile-nav-wrap")) return true;
      const scroller = element.closest(".workspace, .utd-hub_content")?.getBoundingClientRect();
      if (scroller && (y < scroller.top || y > scroller.bottom)) return true;
      return Boolean(hit && (hit === element || element.contains(hit)
        || (hit instanceof HTMLLabelElement && hit.control === element)));
    };
    const problems: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(controls)) {
      if ((element as HTMLButtonElement).disabled) continue;
      if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (getComputedStyle(element).pointerEvents === "none") continue;
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height || box.bottom <= 0 || box.top >= innerHeight) continue;
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (!hits(element, x, y)) continue;
      const tall = box.height >= MIN - 0.5 || (hits(element, x, y - reach) && hits(element, x, y + reach));
      const wide = box.width >= MIN - 0.5 || (hits(element, x - reach, y) && hits(element, x + reach, y));
      if (tall && wide) continue;
      const name = element.getAttribute("aria-label") || element.textContent?.trim().replace(/\s+/g, " ").slice(0, 40) || element.tagName;
      problems.push(`${Math.round(box.width)}x${Math.round(box.height)} "${name}" (${String(element.className).split(" ")[0] || element.tagName.toLowerCase()})`);
    }
    return problems;
  });
}

async function expectTouchSafe(page: Page, screen: string) {
  expect(await undersizedTargets(page), `undersized tap targets on ${screen}`).toEqual([]);
}

test.describe("iPhone tap targets", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    });
  });

  test("simple Gym and Chores, the hold menu, the chore form and the tab editor are at least 44px", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await openDockTab(page, "Gym");
    await expect(page.getByRole("region", { name: "Next workout" })).toBeVisible();
    await expectTouchSafe(page, "simple Gym");
    await openDockTab(page, "Chores");
    const chore = page.getByRole("region", { name: "Your chores" }).locator(".simple-check").first();
    await expect(chore).toBeVisible();
    await expectTouchSafe(page, "simple Chores");
    await hold(page, chore);
    await expectTouchSafe(page, "hold menu");
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Add a chore" }).click();
    await expectTouchSafe(page, "chore form");
    await page.getByRole("button", { name: "Cancel" }).click();
    await hold(page, page.locator(".mobile-nav-wrap").getByRole("button", { name: "Gym", exact: true }));
    await expect(page.getByRole("region", { name: "Edit tabs" })).toBeVisible();
    await expectTouchSafe(page, "tab editor");
  });

  test("Events, Chores, Dining, Profiles and More controls are at least 44px", async ({ page }) => {
    await savePreferences(page, DETAILED);
    await page.goto("/", { waitUntil: "networkidle" });
    await expectTouchSafe(page, "Events");
    await page.getByRole("button", { name: "Search events" }).click();
    await expectTouchSafe(page, "Events search");

    await openDockTab(page, "Chores");
    await expect(page.getByRole("button", { name: /^Complete / }).first()).toBeVisible();
    await expectTouchSafe(page, "Chores");
    await page.getByText("Assignment and repeat").click();
    await page.getByText("Assignment and repeat").scrollIntoViewIfNeeded();
    await expectTouchSafe(page, "chore options");

    await openDockTab(page, "Dining");
    await expectTouchSafe(page, "Dining");
    await page.locator(".mobile-nav-wrap").getByRole("button", { name: /^Profile and more/ }).click();
    await expectTouchSafe(page, "Profiles");

    for (const [link, screen] of [["To Do", "To Do"], ["Campus hours", "Campus hours"], ["Settings", "Settings"]] as const) {
      if (!(await page.getByRole("dialog", { name: "Profiles" }).isVisible())) {
        await page.locator(".mobile-nav-wrap").getByRole("button", { name: /^Profile and more/ }).click();
      }
      await page.getByRole("dialog", { name: "Profiles" }).getByRole("button", { name: new RegExp(`^${link}`) }).click();
      await expect(page.getByRole("button", { name: "Back", exact: true }).filter({ visible: true })).toBeVisible();
      await expectTouchSafe(page, screen);
    }
  });

  test("Tide's controls are at least 44px", async ({ page }) => {
    await page.goto("/?view=tide", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: "Pet", exact: true })).toBeVisible();
    await expectTouchSafe(page, "Tide");
    for (const panel of ["Week", "Tricks", "World", "Badges"]) {
      await page.getByRole("button", { name: panel, exact: true }).click();
      await expect(page.getByRole("region", { name: panel })).toBeVisible();
      await expectTouchSafe(page, `Tide's ${panel}`);
    }
  });

  test("Gym and workout controls are at least 44px", async ({ page }) => {
    await savePreferences(page, DETAILED);
    await page.goto("/", { waitUntil: "networkidle" });
    await openDockTab(page, "Gym");
    await expectTouchSafe(page, "Gym");

    await page.getByRole("button", { name: "Workout log" }).click();
    await expectTouchSafe(page, "Workout log");
    await page.getByRole("button", { name: "Progress", exact: true }).click();
    await expectTouchSafe(page, "Gym progress");
    await page.getByRole("button", { name: "History", exact: true }).click();
    await expectTouchSafe(page, "Gym history");

    await page.getByRole("button", { name: "Workout", exact: true }).click();
    await page.getByRole("button", { name: "Start Upper A workout" }).click();
    await expect(page.locator(".mobile-nav-wrap")).toBeHidden();
    await expectTouchSafe(page, "active workout");
  });
});
