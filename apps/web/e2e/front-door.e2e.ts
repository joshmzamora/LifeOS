import { ICON_IDS } from "../src/lib/brand/mark";
import { TAB_KEYS } from "../src/lib/preferences/preferences";
import { expect, test as base, type FrameLocator, type Page } from "@playwright/test";

// Not the shared fixture: that one skips the website.
const test = base.extend<{ quiet: void }>({
  quiet: [async ({ page }, use) => {
    await page.route("**/api/**", (route) => route.fulfill({ status: 503, json: {} }));
    await use();
  }, { auto: true }],
});
/** The app in the website's frame, once it is up. */
async function demoIn(page: Page): Promise<FrameLocator> {
  await expect(page.locator('[data-demo="ready"]')).toBeVisible({ timeout: 30_000 });
  return page.frameLocator('iframe[title="Pod demo"]');
}
const tab = (demo: FrameLocator, name: string) => demo.locator(".mobile-nav-wrap").getByRole("button", { name, exact: true });
/** On a phone the demo opens to the whole screen. */
async function play(page: Page): Promise<FrameLocator> {
  const demo = await demoIn(page);
  await page.getByRole("button", { name: "Try it" }).click();
  await expect(page.getByRole("button", { name: "Close the demo" })).toBeVisible();
  return demo;
}
// Playwright's own way of blocking service workers trips over a frame that can't have one.
const isOurs = (message: string) => !message.startsWith("Service Worker is disabled");
const icon = (page: Page) => page.locator('head link[rel="apple-touch-icon"]').getAttribute("href");

test("a phone's browser opens the website, where the chosen icon is the one iPhone would add", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", error => { if (isOurs(error.message)) errors.push(error.message); });
  await page.goto("/");
  await expect(page).toHaveURL(/\/get$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await icon(page)).toBe("/icons/pod-word-180.png");

  await demoIn(page);
  expect(errors).toEqual([]);
  await page.getByRole("radio", { name: "Varsity" }).click();
  await page.getByRole("radio", { name: "One ring" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-corners", "sharp");
  await expect(page).toHaveURL(/\/get\/varsity-ring$/);
  await page.getByRole("button", { name: "Add to Home Screen" }).first().click();
  await expect(page.getByRole("dialog", { name: "Add to Home Screen" })).toContainText("Tap Share");
  expect(await icon(page)).toBe("/icons/varsity-ring-180.png");
  expect((await request.get("/icons/varsity-ring-180.png")).headers()["content-type"]).toBe("image/png");
  const manifest = await (await request.get(await page.locator('head link[rel="manifest"]').getAttribute("href") ?? "")).json();
  expect(manifest).toMatchObject({ name: "Pod", start_url: "/?icon=varsity-ring" });
  await expect(page.locator('head link[rel="manifest"]')).toHaveCount(1);
});

test("the demo is the app: what a visitor does there works, is answered, and reaches nobody", async ({ page }) => {
  test.setTimeout(120_000);
  const asked: string[] = [];
  page.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/api/")) asked.push(`${request.method()} ${new URL(request.url()).pathname}`); });
  page.on("websocket", (socket) => asked.push(socket.url()));
  await page.goto("/get");
  const demo = await play(page);
  const hint = page.locator(".door-hint");

  // A chore gives Tide its fish. The names are invented: the website never says who lives in the suite.
  await tab(demo, "Chores").click();
  await expect(hint).toHaveText("Check off a chore");
  await expect(demo.getByText("Kai", { exact: true })).toBeVisible();
  await expect(demo.getByText(/Josh|Joel|Arav/)).toHaveCount(0);
  await demo.locator(".simple-check").first().click();
  await expect(hint).toContainText("Tide got a fish.");
  await hint.click();
  await expect(demo.locator(".tide-line")).toContainText(/You fed Tide|Kai fed Tide/);

  await tab(demo, "Gym").click();
  await demo.getByRole("button", { name: "Start Upper A" }).click();
  await demo.getByRole("button", { name: "Log set 1" }).click();
  await expect(hint).toContainText("Logged.");
  // The next idea leaves the workout and opens its screen.
  await expect(hint).toContainText("Dining", { timeout: 10_000 });
  await hint.click();
  // Whatever the hour: breakfast has no pizza.
  await demo.getByRole("button", { name: "Dinner", exact: true }).click();
  await demo.getByRole("button", { name: /^Oven/ }).click();
  await demo.getByRole("button", { name: /Margherita pizza/ }).first().click();
  await expect(hint).toHaveText("You’ll see when it’s back.");

  await tab(demo, "Events").click();
  await demo.locator(".event-poster").first().click();
  await demo.getByRole("button", { name: "I’m in" }).click();
  await expect(demo.getByRole("button", { name: "You’re in" })).toBeVisible();
  await expect(hint).toHaveText("Your suite can see you’re in.");
  await demo.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();

  // Only the page itself asked for anything, and only for the public calendar.
  expect(asked).toEqual(["GET /api/events/dallas"]);
  expect(await page.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)])).toEqual([[], []]);
  // The phone's Back closes the demo and stays on the page.
  await page.goBack();
  await expect(page.getByRole("button", { name: "Try it" })).toBeVisible();
  await expect(page).toHaveURL(/\/get$/);
});

test("the browser keeps the demo away from real storage, the network and the page", async ({ page }) => {
  await page.addInitScript(() => { if (window === window.top) localStorage.setItem("lifeos.workspace", "real_workspace_123456"); });
  await page.goto("/get");
  await demoIn(page);
  const frame = page.frames().find((candidate) => candidate.url().includes("/get/demo"))!;
  expect(await frame.evaluate(async () => {
    const refused = (attempt: () => unknown) => { try { attempt(); return false; } catch { return true; } };
    return {
      origin: self.origin,
      workspace: localStorage.getItem("lifeos.workspace") === "real_workspace_123456",
      database: refused(() => indexedDB.open("anything")),
      page: refused(() => window.parent.document),
      network: await new Promise((resolve) => {
        const request = new XMLHttpRequest();
        request.onload = () => resolve("answered");
        request.onerror = () => resolve("blocked");
        request.open("GET", "/api/shared-suite");
        request.send();
      }),
    };
  })).toEqual({ origin: "null", workspace: false, database: true, page: true, network: "blocked" });
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(["lifeos.workspace"]);
  // Opened by itself, it leads to the website.
  await page.goto("/get/demo");
  await expect(page).toHaveURL(/\/get$/);
});

test("a vibe picked in the demo is worn by the page and by the icon", async ({ page }) => {
  await page.goto("/get");
  const demo = await demoIn(page);
  await page.locator(".door-inside").getByRole("button", { name: /^Settings/ }).click();
  await demo.getByRole("radio", { name: /Arcade/ }).or(demo.getByRole("button", { name: /Arcade/ })).first().click();
  await expect(page.locator(".door-hint")).toHaveText("All yours.");
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-accent", "purple");
  // Back to the page, then the steps, on the page that carries this icon.
  await page.getByRole("button", { name: "Get Pod" }).click();
  await expect(page.getByRole("dialog", { name: "Add to Home Screen" })).toBeVisible();
  await expect(page).toHaveURL(/\/get\/arcade-word$/);
  expect(await icon(page)).toBe("/icons/arcade-word-180.png");
});

test("a computer has the demo beside the words, as a phone or as a computer", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, userAgent: undefined, serviceWorkers: "block" });
  const page = await context.newPage();
  await page.goto("/get");
  const demo = await demoIn(page);
  const ideas = page.getByRole("list", { name: "Things to try" });
  await ideas.getByRole("button", { name: "Check off a chore" }).click();
  await demo.locator(".simple-check").first().click();
  await expect(ideas.getByRole("listitem").first()).toContainText("Tide got a fish.");
  await page.getByRole("button", { name: "Computer", exact: true }).click();
  await expect(demo.getByRole("heading", { name: /, Sam$/ })).toBeVisible();
  await expect(demo.locator(".sidebar")).toBeVisible();
  await page.getByRole("button", { name: "Phone", exact: true }).click();
  await expect(demo.locator(".sidebar")).toBeHidden();
  await expect(demo.locator(".tide-view")).toBeVisible();
  await page.getByRole("group", { name: "Vibe" }).getByRole("button", { name: "Varsity" }).click();
  await expect(demo.locator("html")).toHaveAttribute("data-lifeos-accent", "blue");
  await context.close();
});

test("without the demo the page still leads to Pod", async ({ page }) => {
  // The page waits 25 seconds before it says so.
  await page.addInitScript(() => {
    const later = window.setTimeout.bind(window);
    window.setTimeout = ((run: TimerHandler, ms?: number, ...rest: unknown[]) => later(run, ms === 25_000 ? 300 : ms, ...rest)) as typeof window.setTimeout;
  });
  await page.route("**/get/demo", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  await page.goto("/get");
  await expect(page.getByText("The demo didn’t load.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Just look around" })).toBeVisible();
});

test("looking around opens the app with a profile of its own, and the website stays away after that", async ({ page }) => {
  const events = Array.from({ length: 8 }, (_, index) => {
    const start = Date.now() + (index + 1) * 3 * 3_600_000;
    return { externalId: `real-${index}`, title: `Real Concert ${index}`, start: new Date(start).toISOString(), end: new Date(start + 3_600_000).toISOString(), allDay: false, venue: `Hall ${index}`, url: "https://example.com/e", sourceIds: ["visit-plano"] };
  });
  await page.route("**/api/events/dallas", (route) => route.fulfill({ json: { events } }));
  await page.goto("/get");
  const demo = await play(page);
  await tab(demo, "Events").click();
  // The real calendar, which the page hands to the demo.
  await expect(demo.locator(".event-poster").first()).toContainText("Real Concert");
  await page.getByRole("button", { name: "Close the demo" }).click();
  // The page saves nothing.
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  await page.getByRole("link", { name: "Just look around" }).click();
  await expect(page.locator(".app-shell")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("lifeos.personal-profile.v1"))).toBe("none");
  await page.goto("/");
  await expect(page.locator(".app-shell")).toBeVisible();
  await expect(page).not.toHaveURL(/get/);
  // A stranger is nobody's roommate.
  await expect(page.getByRole("button", { name: "Profile and more, current profile You" })).toBeVisible();
  await page.locator(".mobile-nav-wrap").getByRole("button", { name: "Chores", exact: true }).click();
  await expect(page.getByText("This list belongs to a suite.")).toBeVisible();
  await expect(page.getByText("Joel")).toHaveCount(0);
  await page.getByRole("button", { name: "Choose your name" }).click();
  // Who lives here shows only after they say they do.
  const sheet = page.getByRole("dialog", { name: "Profiles" });
  await expect(sheet.getByText("Josh")).toHaveCount(0);
  await sheet.getByRole("button", { name: "I live here" }).click();
  await expect(page.getByRole("dialog", { name: "Who are you?" }).getByRole("button", { name: "Josh" })).toBeVisible();
  // Their private workspace is filed under nobody else's name.
  expect(await page.evaluate(() => ["josh", "joel", "arav"].map((id) => localStorage.getItem(`lifeos.profile-workspace.${id}.v1`)))).toEqual([null, null, null]);
});

test("the installed app opens in its icon's colors and vibe, and asks who it is for once", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.goto("/?icon=arcade-rings");
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-icon", "arcade");
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-accent", "purple");
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-lettering", "typed");
  const profiles = page.getByRole("dialog", { name: "Who are you?" });
  await expect(profiles).toBeVisible();
  await expect(profiles.getByRole("heading", { name: "Who are you?" })).toBeVisible();
  // Only an answer closes it.
  await page.keyboard.press("Escape");
  const documentStart = await page.evaluate(() => performance.timeOrigin);
  await profiles.getByRole("button", { name: "Joel" }).click();
  await expect(page.getByRole("button", { name: "Profile and more, current profile Joel" })).toBeVisible();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-profile", "joel");
  // The icon was their choice, so its look is theirs too.
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-accent", "purple");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-lifeos-icon", "arcade");
  await expect(page.locator(".lifeos-launch-screen")).toHaveCount(0);
  await page.waitForTimeout(2_500);
  await expect(profiles).toHaveCount(0);
});

test("first launch can enter guest mode in place without claiming a named workspace", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  const named = roommateRequests(page);
  await page.goto("/?view=utd#gym");
  const start = await page.evaluate(() => performance.timeOrigin);
  await page.getByRole("button", { name: "Just looking around" }).click();
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(start);
  expect(await page.evaluate(() => localStorage.getItem("lifeos.personal-profile.v1"))).toBe("none");
  expect(named).toEqual([]);
});

test("an interrupted install still asks before accepting a profile", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.goto("/?icon=arcade-rings");
  const question = page.getByRole("dialog", { name: "Who are you?" });
  await expect(question).toBeVisible();
  await page.reload();
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: "Josh" }).click();
  await expect(question).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("lifeos.personal-profile.v1"))).toBe("josh");
});

/** Requests, live connections included, that name a roommate. */
function roommateRequests(page: Page): string[] {
  const named: string[] = [];
  const roommate = /^(josh|joel|arav)$/;
  page.on("request", (request) => { if (roommate.test(request.headers()["x-lifeos-profile"] ?? "")) named.push(request.url()); });
  page.on("websocket", (socket) => { if (roommate.test(new URL(socket.url()).searchParams.get("profile") ?? "")) named.push(socket.url()); });
  return named;
}

test("someone new who opens a link is a guest, also the next time", async ({ page }) => {
  const named = roommateRequests(page);
  for (const link of ["/?view=todo", "/?view=roommates", "/?view=settings", "/"]) {
    await page.goto(link);
    if (link !== "/") {
      await expect(page.getByRole("button", { name: "Profile and more, current profile You" })).toBeVisible();
      await page.waitForTimeout(1_000);
    } else await expect(page).toHaveURL(/\/get$/);
  }
  expect(named).toEqual([]);
  expect(await page.evaluate(() => ["josh", "joel", "arav"].map((id) => localStorage.getItem(`lifeos.profile-workspace.${id}.v1`)))).toEqual([null, null, null]);
});

test("an installed app asks for nobody's data until it is told who it is for", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  const named = roommateRequests(page);
  const question = page.getByRole("dialog", { name: "Who are you?" });
  for (let launch = 0; launch < 2; launch++) {
    await page.goto("/?view=todo");
    await expect(question).toBeVisible();
    await page.waitForTimeout(1_000);
  }
  expect(named).toEqual([]);
  const guest = await page.evaluate(() => localStorage.getItem("lifeos.workspace"));
  await question.getByRole("button", { name: "Josh" }).click();
  await expect(page.getByRole("button", { name: "Profile and more, current profile Josh" })).toBeVisible();
  await expect.poll(() => named.length).toBeGreaterThan(0);
  // What was opened while nobody had answered is not filed as Josh's.
  expect(await page.evaluate(() => localStorage.getItem("lifeos.profile-workspace.josh.v1"))).not.toBe(guest);
});

test("a phone with data from before profiles were saved stays Josh's, with its workspace and settings", async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("lifeos.workspace") !== null) return;
    localStorage.setItem("lifeos.workspace", "old_workspace_123456");
    localStorage.setItem("lifeos.preferences", JSON.stringify({ timeFormat: "24-hour" }));
    localStorage.setItem("lifeos.appearance.v1", "dark");
  });
  const workspaces = new Set<string>();
  page.on("request", (request) => { const id = request.headers()["x-lifeos-workspace"]; if (id) workspaces.add(id); });
  for (let visit = 0; visit < 2; visit++) {
    await page.goto("/?view=settings");
    await expect(page.getByRole("button", { name: "Profile and more, current profile Josh" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-lifeos-theme", "dark");
    await page.locator(".settings-group > summary", { hasText: "Advanced" }).click();
    await expect(page.getByLabel("Time format")).toHaveValue("24-hour");
    expect(await page.evaluate(() => localStorage.getItem("lifeos.profile-workspace.josh.v1"))).toBe("old_workspace_123456");
  }
  await expect.poll(() => [...workspaces]).toContain("old_workspace_123456");
  expect([...workspaces].filter((id) => id !== "old_workspace_123456" && !id.startsWith("lifeos-shared-"))).toEqual([]);
});

test("every screen Pod has is listed, and opens in the demo", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/get");
  await demoIn(page);
  const entries = page.locator(".door-inside li button");
  await expect(entries).toHaveCount(TAB_KEYS.length);
  expect(new Set(await entries.locator("strong").allTextContents()).size).toBe(TAB_KEYS.length);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const frame = page.frames().find((candidate) => candidate.url().includes("/get/demo"))!;
  for (const [label, where] of [["Events", "view=upcoming"], ["Gym", "#gym"], ["Chores", "view=roommates"], ["Dining", "#dining"], ["Tide", "view=tide"], ["Home", "view=home"], ["Hours", "#hours"], ["To Do", "view=todo"], ["Settings", "view=settings"]]) {
    await entries.filter({ has: page.getByText(label, { exact: true }) }).click();
    await expect(page.locator(".door-hint")).not.toBeEmpty();
    await expect.poll(() => frame.evaluate(() => location.search + location.hash), { message: label }).toContain(where);
    await page.getByRole("button", { name: "Close the demo" }).click();
    await expect(page.getByRole("button", { name: "Close the demo" })).toHaveCount(0);
  }
});

test("Add Pod explains each platform and recovers from an expired install prompt", async ({ page }) => {
  await page.goto("/get");
  await demoIn(page);
  await page.evaluate(() => {
    window.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt: () => Promise.reject(new Error("expired")) }));
  });
  await page.getByRole("button", { name: "Add to Home Screen" }).first().click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Edit Actions");
  await expect(sheet).toContainText("Open as Web App");
  await sheet.getByRole("button", { name: "Android" }).click();
  await expect(sheet).toContainText("Install and create shortcut");
  await sheet.getByRole("button", { name: "Computer" }).click();
  await expect(sheet).toContainText("Add to Dock");
  await expect(sheet).toContainText("Install this site as an app");
  await expect(sheet).toContainText("Install page as app");

  // Back closes the steps and stays here; closing them leaves nothing behind for Back.
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/get$/);
  await page.getByRole("button", { name: "Install Pod" }).first().click();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => Boolean(history.state?.steps))).toBe(false);
});

test("every install page serves its chosen Apple icon, manifest and launch URL", async ({ request }) => {
  for (const id of ICON_IDS) {
    const page = await request.get(`/get/${id}`);
    expect(page.ok()).toBe(true);
    const markup = await page.text();
    const manifest = id === "pod-word" ? "/manifest.webmanifest" : `/get/${id}/app.webmanifest`;
    expect(markup).toContain(`href="${manifest}"`);
    const apple = `/icons/${id}-180.png`;
    expect(markup).toContain(`href="${apple}"`);
    const data = await (await request.get(manifest)).json();
    expect(data).toMatchObject({ display: "standalone", start_url: id === "pod-word" ? "/" : `/?icon=${id}` });
    expect(data.icons).toHaveLength(3);
    for (const src of [apple, ...data.icons.map((icon: { src: string }) => icon.src)]) {
      expect(src).toContain(`/icons/${id}-`);
      expect((await request.get(src)).headers()["content-type"]).toBe("image/png");
    }
  }
});
