import type { Page } from "@playwright/test";
import { expect, openDockTab, test } from "./fixtures";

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

async function openMore(page: Page, destination: string | RegExp) {
  await openDockTab(page, "More");
  await page.getByRole("navigation", { name: "More sections" }).getByRole("button", { name: destination }).first().click();
}

test.describe("iPhone tap targets", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    });
  });

  test("calendar, To Do and Dining controls are at least 44px", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await expectTouchSafe(page, "Upcoming");

    await page.getByRole("button", { name: "My calendar", exact: true }).click();
    await expectTouchSafe(page, "My Calendar");
    await page.getByRole("button", { name: "Add calendar event" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectTouchSafe(page, "event editor");
    await page.getByRole("dialog").getByRole("button", { name: "Task", exact: true }).click();
    await expectTouchSafe(page, "task editor");
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    await openDockTab(page, "To Do");
    await expectTouchSafe(page, "To Do");
    await openDockTab(page, "Dining");
    await expectTouchSafe(page, "Dining");
  });

  test("More, Settings, Roommates, Track and campus controls are at least 44px", async ({ page }) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await openDockTab(page, "More");
    await expectTouchSafe(page, "More");

    await openMore(page, /Settings/);
    await expectTouchSafe(page, "Settings");

    await openMore(page, /Roommates/);
    await expectTouchSafe(page, "Roommates chores");
    await page.getByText("Assignment and repeat").click();
    await expectTouchSafe(page, "Roommates chore options");
    await page.getByRole("tablist", { name: "Roommates sections" }).getByRole("tab").last().click();
    await expectTouchSafe(page, "Roommates calendar comparison");
    await page.getByRole("button", { name: "Close comparison" }).click();

    await openMore(page, /Track/);
    await expect(page.locator(".tracker-app")).toBeVisible();
    await expectTouchSafe(page, "Track");

    await openMore(page, /Campus hours/);
    await expectTouchSafe(page, "Campus hours");
  });

  test("Gym and workout controls are at least 44px", async ({ page }) => {
    page.on("dialog", (dialog) => dialog.dismiss());
    await page.goto("/", { waitUntil: "networkidle" });
    await openMore(page, "Gym");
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
