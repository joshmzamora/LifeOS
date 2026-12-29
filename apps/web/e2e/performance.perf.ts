import { getPersonalProfile } from "../src/lib/personalization/personal-profile";
import { expect, openDockTab, openMoreScreen, openTaskLists, test } from "./fixtures";

test("profiles personal-state hydration during focus and warm reload", async ({ page }) => {
  const requests: { method: string; path: string; start: number; end?: number }[] = [];
  const active = new Map<import("@playwright/test").Request, typeof requests[number]>();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let gated = true;
  await page.route("**/api/personal-state/**", async route => {
    if (gated && route.request().method() === "GET") await gate;
    await route.continue();
  });
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (!/^\/api\/(personal-state\/|data$|commands\/proposals$|proposals\/)/.test(path)) return;
    const record = { method: request.method(), path, start: Date.now() };
    requests.push(record);
    active.set(request, record);
  });
  page.on("requestfinished", request => {
    const record = active.get(request);
    if (record) record.end = Date.now();
    active.delete(request);
  });
  const reads = () => requests.filter(r => r.method === "GET" && r.path.startsWith("/api/personal-state/"));
  const start = Date.now();
  await page.goto("/?view=todo");
  await openTaskLists(page);
  await expect.poll(() => reads().length).toBeGreaterThanOrEqual(6);
  const beforeFocus = reads().length;
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await expect(page.getByRole("searchbox", { name: "Search tasks" })).toBeVisible();
  const interactionStart = Date.now();
  await page.getByRole("searchbox", { name: "Search tasks" }).fill("sync probe");
  await expect(page.getByRole("button", { name: "Clear", exact: true })).toBeVisible();
  const interactionMs = Date.now() - interactionStart;
  const duringFocus = reads().length;
  gated = false;
  release();
  await expect.poll(() => reads().filter(r => r.end !== undefined).length).toBeGreaterThanOrEqual(duringFocus);
  const hydrationMs = Date.now() - start;
  console.log("PERF_SYNC_OVERLAP", JSON.stringify({ beforeFocus, duringFocus, interactionMs, hydrationMs, reads: reads().map(r => ({ path: r.path, ms: (r.end ?? Date.now()) - r.start })) }));
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(key => key.includes("personal-profile.seed") && localStorage.getItem(key) === "done"))).toBe(true);
  console.log("PERF_SYNC_TOTAL", JSON.stringify({ total: reads().length, requests: reads().map(r => ({ path: r.path, start: r.start - start, end: r.end === undefined ? null : r.end - start })) }));
  const seededProposals = requests.filter(r => r.path === "/api/commands/proposals").length;
  expect(beforeFocus).toBe(6);
  expect(duringFocus).toBe(6);
  const profile = getPersonalProfile("josh");
  expect(seededProposals).toBe(profile.events.length + profile.routines.length);
  // Observe past the local scan and upload debounce, before the minute poll.
  await page.waitForTimeout(5_500);
  expect(reads()).toHaveLength(6);
  const laterFocus = Date.now();
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await expect.poll(() => reads().filter(r => r.end !== undefined).length).toBe(12);
  // Both signals describe the same return. Catch a second queued pass too.
  await page.waitForTimeout(500);
  expect(reads()).toHaveLength(12);
  expect(reads().slice(6).every(r => r.start >= laterFocus)).toBe(true);
  console.log("PERF_SYNC_FRESHNESS", JSON.stringify({ beforeLaterFocus: 6, afterLaterFocus: reads().length, snapshotReads: requests.filter(r => r.path === "/api/data" && r.method === "GET").length }));
  requests.length = 0;
  const warmStart = Date.now();
  await page.reload();
  await openTaskLists(page);
  await expect(page.getByRole("searchbox", { name: "Search tasks" })).toBeVisible();
  const warmMs = Date.now() - warmStart;
  await expect.poll(() => reads().filter(r => r.end !== undefined).length).toBeGreaterThanOrEqual(6);
  const warmReads = reads().length;
  await page.getByLabel("Task options").click();
  await page.getByRole("button", { name: "Track", exact: true }).click();
  await expect(page.locator(".tracker-app")).toBeVisible();
  console.log("PERF_SYNC_WARM", JSON.stringify({ seededProposals, warmMs, warmReads, afterNavigationReads: reads().length, proposals: requests.filter(r => r.path === "/api/commands/proposals").length }));
  expect(warmReads).toBe(6);
  expect(reads()).toHaveLength(6);
  expect(requests.filter(r => r.path === "/api/commands/proposals")).toHaveLength(0);
});

test("profiles cold launch and first mobile destination interactions", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
  });
  const api: { path: string; ms: number }[] = [];
  page.on("requestfinished", request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) api.push({ path: url.pathname, ms: Math.round(request.timing().responseEnd) });
  });
  const start = Date.now();
  await page.goto("/?view=todo");
  await openTaskLists(page);
  await expect(page.locator(".lifeos-launch-screen:not([data-leaving])")).toHaveCount(0);
  const launch = Date.now() - start;
  await expect(page.getByRole("searchbox", { name: "Search tasks" })).toBeVisible();
  const useful = Date.now() - start;
  const interaction = Date.now();
  await page.getByRole("searchbox", { name: "Search tasks" }).fill("profiling query");
  await expect(page.getByRole("button", { name: "Clear", exact: true })).toBeVisible();
  const search = Date.now() - interaction;
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.getByLabel("Task options").click();
  const trackStart = Date.now();
  await page.getByRole("button", { name: "Track", exact: true }).click();
  await expect(page.locator(".tracker-app")).toBeVisible();
  const track = Date.now() - trackStart;

  const gymStart = Date.now();
  await openDockTab(page, "Gym");
  await expect(page.getByRole("button", { name: /^Past workouts/ })).toBeVisible();
  const gym = Date.now() - gymStart;

  const historyStart = Date.now();
  await page.getByRole("button", { name: /^Past workouts/ }).click();
  await expect(page.getByRole("searchbox", { name: "Search workout history" })).toBeVisible();
  const history = Date.now() - historyStart;
  await page.getByRole("button", { name: "Close Gym", exact: true }).click();

  // The corner button retreats when Gym scrolls down to Past workouts.
  await page.locator(".utd-hub_content:visible").evaluate(element => element.scrollTo(0, 0));
  const hoursStart = Date.now();
  await openMoreScreen(page, "Campus hours");
  await expect(page.getByLabel("Search UTD places")).toBeVisible();
  const hours = Date.now() - hoursStart;
  const navigation = await page.evaluate(() => {
    const timing = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    return { responseEnd: timing.responseEnd, domInteractive: timing.domInteractive, domContentLoaded: timing.domContentLoadedEventEnd };
  });
  console.log("PERF_NAVIGATION", JSON.stringify({ launch, useful, search, track, gym, history, hours, navigation, api }));
});

function frameIntervals(page: import("@playwright/test").Page, selector: string, rowSelector: string, jump = false) {
  return page.locator(selector).evaluate(async (element, { rowSelector, jump }) => {
    const intervals: number[] = [];
    let peakRows = 0;
    const previousScrollBehavior = element.style.scrollBehavior;
    element.style.scrollBehavior = "auto";
    let previous = performance.now();
    const initialHeight = element.scrollHeight;
    const max = initialHeight - element.clientHeight;
    const row = element.querySelector(rowSelector)?.closest<HTMLElement>("[data-index]");
    if (!row?.offsetHeight) throw new Error("Expected a mounted virtual row before scrolling");
    const rowHeight = row.offsetHeight;
    for (let frame = 0; frame < 60; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const now = performance.now();
      intervals.push(now - previous);
      previous = now;
      peakRows = Math.max(peakRows, element.querySelectorAll(rowSelector).length);
      element.scrollTop = jump ? Math.max(0, max - frame * max / 60) : Math.max(0, element.scrollTop - 80);
    }
    intervals.sort((a, b) => a - b);
    element.style.scrollBehavior = previousScrollBehavior;
    return { p95: intervals[Math.floor(intervals.length * 0.95)] ?? 0, max: intervals.at(-1) ?? 0, peakRows, rowHeight, heightChange: element.scrollHeight - initialHeight };
  }, { rowSelector, jump });
}

function idleFrameIntervals(page: import("@playwright/test").Page) {
  return page.evaluate(async () => {
    const intervals: number[] = [];
    let previous = performance.now();
    for (let frame = 0; frame < 60; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const now = performance.now();
      intervals.push(now - previous);
      previous = now;
    }
    intervals.sort((a, b) => a - b);
    return { p95: intervals[Math.floor(intervals.length * 0.95)] ?? 0, max: intervals.at(-1) ?? 0 };
  });
}

// Supplemental controls retain the original 80px/frame benchmark above.
async function scrollControls(page: import("@playwright/test").Page, selector: string, rowSelector: string) {
  return page.locator(selector).evaluate(async (element, rowSelector) => {
    const plain = document.createElement("div");
    plain.style.cssText = `position:fixed;inset:0;overflow:auto;background:white;height:${element.clientHeight}px;z-index:99999`;
    const spacer = document.createElement("div");
    spacer.style.height = `${element.scrollHeight}px`;
    plain.append(spacer);
    const sample = async (target: Element, move: boolean, query: boolean) => {
      const intervals: number[] = [], synchronous: number[] = [];
      let events = 0, sampledRows = 0;
      const listener = () => { events++; };
      target.addEventListener("scroll", listener);
      target.scrollTop = target.scrollHeight;
      let previous = performance.now();
      for (let i = 0; i < 30; i++) {
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        const now = performance.now();
        intervals.push(now - previous);
        previous = now;
        if (query) sampledRows += target.querySelectorAll(rowSelector).length;
        if (move) target.scrollTop = Math.max(0, target.scrollTop - 80);
        synchronous.push(performance.now() - now);
      }
      target.removeEventListener("scroll", listener);
      const p95 = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length * .95)];
      return { p95: p95(intervals), synchronousP95: p95(synchronous), events, sampledRows };
    };
    const sampledIdle = await sample(element, false, true);
    const appWithoutQuery = await sample(element, true, false);
    document.body.append(plain);
    try {
      return { sampledIdle, appWithoutQuery, plainScroll: await sample(plain, true, true) };
    } finally { plain.remove(); }
  }, rowSelector);
}

for (const count of [1_000, 5_000]) {
test(`profiles production To Do virtualization with ${count} tasks`, async ({ page }) => {
  const tasks = Array.from({ length: count }, (_, index) => ({
    id: `perf-task-${String(index).padStart(4, "0")}`,
    title: `Benchmark task ${String(index).padStart(4, "0")}`,
    completed: false,
    priority: "normal",
    schedulingType: "flexible",
    createdAt: "2026-11-01T12:00:00.000Z",
    updatedAt: "2026-11-01T12:00:00.000Z",
  }));
  const snapshot = { revision: 1, tasks };
  await page.routeWebSocket("**/api/shared-todos/live**", socket => socket.send(JSON.stringify(snapshot)));
  await page.route("**/api/shared-todos**", route => {
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(snapshot) });
  });
  const started = Date.now();
  await page.goto("/?view=todo");
  await openTaskLists(page);
  await expect(page.getByText("Benchmark task 0000", { exact: true })).toBeVisible();
  const firstTaskMs = Date.now() - started;
  const topCount = await page.locator("[data-lifeos-task-row]").count();
  const initialNodes = await page.locator("body *").count();
  const idle = await idleFrameIntervals(page);
  await page.locator(".workspace").evaluate(element => { element.scrollTop = element.scrollHeight; element.dispatchEvent(new Event("scroll")); });
  const lastTitle = `Benchmark task ${String(count - 1).padStart(4, "0")}`;
  await expect(page.getByText(lastTitle, { exact: true })).toBeVisible();
  const bottomCount = await page.locator("[data-lifeos-task-row]").count();
  const scroll = await frameIntervals(page, ".workspace", "[data-lifeos-task-row]");
  const jump = await frameIntervals(page, ".workspace", "[data-lifeos-task-row]", true);
  console.log(`PERF_TODO_${count}`, JSON.stringify({ firstTaskMs, topCount, bottomCount, initialNodes, idle, scroll, jump }));
  expect(Math.max(topCount, bottomCount, scroll.peakRows, jump.peakRows)).toBeLessThan(60);
  // These fixtures have uniform, collapsed rows. Walking the list should
  // not move the end of the scroll range by more than a single row.
  expect(Math.abs(scroll.heightChange)).toBeLessThanOrEqual(scroll.rowHeight);
  if (process.env.E2E_SCROLL_CONTROLS === "1") console.log(`CONTROL_TODO_${count}`, JSON.stringify(await scrollControls(page, ".workspace", "[data-lifeos-task-row]")));
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  const searchStart = Date.now();
  await search.pressSequentially("Benchmark");
  await expect(page.getByText(`${count} found`, { exact: true })).toBeVisible();
  console.log(`PERF_TODO_SEARCH_${count}`, Date.now() - searchStart);
  await search.fill(lastTitle);
  await expect(page.locator("[data-lifeos-task-row]")).toHaveCount(1);
  await expect(page.getByText(lastTitle, { exact: true })).toBeVisible();
});

test(`profiles production Gym History virtualization with ${count} workouts`, async ({ page }) => {
  const history = Array.from({ length: count }, (_, index) => ({
    id: `perf-workout-${String(index).padStart(4, "0")}`,
    name: `Benchmark workout ${String(index).padStart(4, "0")}`,
    startedAt: "2026-11-01T12:00:00.000Z",
    endedAt: "2026-11-01T13:00:00.000Z",
    restSeconds: 90,
    notes: "",
    exercises: [{ id: `exercise-${index}`, exerciseId: "bench", name: "Bench Press", notes: "", sets: Array.from({ length: 4 }, (_, set) => ({ id: `set-${set}`, weight: 135, reps: 8, rpe: null, completed: true })) }],
  }));
  const state = { version: 1, unit: "lb", routines: [], customExercises: [], activeWorkout: null, history, bodyweight: [], location: null };
  const envelope = { namespace: "gym", payload: state, revision: 1, updatedAt: "2026-11-01T13:00:00.000Z" };
  await page.route("**/api/personal-state/gym**", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(envelope) }));
  await page.goto("/");
  await openDockTab(page, "Gym");
  const historyStarted = Date.now();
  await page.getByRole("button", { name: /^Past workouts/ }).click();
  await expect(page.getByText("Benchmark workout 0000", { exact: true })).toBeVisible();
  const firstWorkoutMs = Date.now() - historyStarted;
  const topCount = await page.locator(".gym-surface_historyCard").count();
  const initialNodes = await page.locator("body *").count();
  const idle = await idleFrameIntervals(page);
  await page.locator(".gym-surface_mainScroll").evaluate(element => { element.scrollTop = element.scrollHeight; element.dispatchEvent(new Event("scroll")); });
  const lastTitle = `Benchmark workout ${String(count - 1).padStart(4, "0")}`;
  await expect(page.getByText(lastTitle, { exact: true })).toBeVisible();
  const bottomCount = await page.locator(".gym-surface_historyCard").count();
  const scroll = await frameIntervals(page, ".gym-surface_mainScroll", ".gym-surface_historyCard");
  const jump = await frameIntervals(page, ".gym-surface_mainScroll", ".gym-surface_historyCard", true);
  console.log(`PERF_HISTORY_${count}`, JSON.stringify({ firstWorkoutMs, topCount, bottomCount, initialNodes, idle, scroll, jump }));
  expect(Math.max(topCount, bottomCount, scroll.peakRows, jump.peakRows)).toBeLessThan(60);
  // These fixtures have uniform, collapsed rows. Walking the list should
  // not move the end of the scroll range by more than a single row.
  expect(Math.abs(scroll.heightChange)).toBeLessThanOrEqual(scroll.rowHeight);
  if (process.env.E2E_SCROLL_CONTROLS === "1") console.log(`CONTROL_HISTORY_${count}`, JSON.stringify(await scrollControls(page, ".gym-surface_mainScroll", ".gym-surface_historyCard")));
  const search = page.getByRole("searchbox", { name: "Search workout history" });
  const started = Date.now();
  await search.pressSequentially("Bench Press");
  await expect(page.getByText(`${count} found`, { exact: true })).toBeVisible();
  console.log(`PERF_HISTORY_SEARCH_${count}`, Date.now() - started);
  await search.fill(lastTitle);
  await expect(page.getByText(lastTitle, { exact: true })).toBeVisible();
  await expect(page.locator(".gym-surface_historyCard")).toHaveCount(1);
});
}

test("profiles the first usable dock on installed launch", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
    const check = () => {
      const dock = document.querySelector(".mobile-nav-wrap");
      const gym = dock?.querySelector<HTMLButtonElement>('button[data-index="1"]');
      if (gym && document.documentElement.dataset.lifeosNavigationManaged === "true") {
        const box = gym.getBoundingClientRect();
        if (!performance.getEntriesByName("dock-ready").length) performance.mark("dock-ready");
        if (box.width && gym.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) {
          performance.mark("dock-usable");
          return;
        }
      }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
  await page.goto("/");
  await page.waitForFunction(() => performance.getEntriesByName("dock-usable").length > 0);
  const timing = await page.evaluate(() => performance.getEntriesByType("mark")
    .filter(mark => mark.name.startsWith("dock-")).map(mark => [mark.name, Math.round(mark.startTime)]));
  console.log("PERF_FIRST_TAP", JSON.stringify(timing));
  await openDockTab(page, "Gym");
  await expect(page.getByRole("heading", { name: "Gym", level: 1 })).toBeVisible();
});

test("profiles starting and logging the first set with 1,000 workouts", async ({ page }) => {
  const routine = { id: "upper-a", name: "Upper A", restSeconds: 90,
    exerciseIds: ["smith-bench", "lat-pulldown", "seated-cable-row", "machine-shoulder-press", "lateral-raise", "triceps-pressdown", "db-curl"] };
  const history = Array.from({ length: 1000 }, (_, i) => ({
    id: "log-" + i, routineId: routine.id, name: routine.name, notes: "", restSeconds: 90,
    startedAt: "2026-11-01T12:00:00Z", endedAt: "2026-11-01T13:00:00Z",
    exercises: [{ id: "lift-" + i, exerciseId: "smith-bench", name: "Smith Bench Press", notes: "",
      sets: Array.from({ length: 3 }, (_, j) => ({ id: "set-" + i + "-" + j, weight: 95, reps: 8, rpe: null, completed: true })) }],
  }));
  const payload = { version: 1, unit: "lb", routines: [routine], customExercises: [], activeWorkout: null, history, bodyweight: [], location: null };
  await page.route("**/api/personal-state/gym**", route => route.fulfill({ json: { namespace: "gym", payload, revision: 1, updatedAt: "2026-11-01T13:00:00Z" } }));
  await page.goto("/?view=utd#gym", { waitUntil: "networkidle" });
  const start = page.getByRole("button", { name: "Start Upper A", exact: true });
  await expect(start).toBeVisible();
  await expect(page.locator(".simple-plan").first()).toContainText("95");
  await page.evaluate(() => {
    let dates = 0;
    const parse = Date.parse;
    Date.parse = value => {
      if (value === "2026-11-01T13:00:00Z") dates++;
      return parse(value);
    };
    document.addEventListener("click", event => {
      const button = (event.target as Element).closest("button");
      const label = button?.getAttribute("aria-label") ?? button?.textContent?.trim();
      if (label !== "Start Upper A" && label !== "Log set 1") return;
      const name = label === "Start Upper A" ? "start" : "log";
      performance.mark(name);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        performance.measure(name + "-frames", name);
        performance.mark(name + "-dates", { detail: dates });
        dates = 0;
      }));
    }, true);
  });
  await start.click();
  const log = page.getByRole("region", { name: "Active workout" });
  await expect(log.getByLabel("Smith Bench Press set 1 weight")).toHaveValue("95");
  await page.waitForFunction(() => performance.getEntriesByName("start-dates").length);
  await log.getByRole("region", { name: "Smith Bench Press" }).getByRole("button", { name: "Log set 1" }).click();
  await expect(log.getByRole("progressbar", { name: "Workout progress" })).toHaveAttribute("aria-valuenow", "1");
  await page.waitForFunction(() => performance.getEntriesByName("log-dates").length);
  console.log("PERF_GYM_SET", await page.evaluate(() => ["start", "log"].map(name => ({
    name, framesMs: Math.round(performance.getEntriesByName(name + "-frames")[0].duration),
    dates: (performance.getEntriesByName(name + "-dates")[0] as PerformanceMark).detail,
  }))));
});

// Measure inside the page so Playwright's actionability waits and polling do
// not count as tab latency. A visible heading measures the screen shell only.
test("profiles first visits and returns from dock release to visible title", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { configurable: true, value: true });
  });
  await page.goto("/?view=upcoming");
  await expect(page.getByRole("heading", { name: "Events", level: 1 })).toBeVisible();
  const results = [];
  for (const pass of ["first", "return"]) {
    for (const name of ["Gym", "Chores", "Dining", "Tide", "Events"]) {
      const button = page.locator(".mobile-nav-wrap").getByRole("button", { name, exact: true });
      const mark = `tab-${pass}-${name}`;
      await button.evaluate((tab, { name, mark }) => {
        window.addEventListener("pointerup", () => {
          const start = performance.now();
          const check = () => {
            const titles = document.querySelectorAll(name === "Tide" ? ".tide-view h1" : ".workspace h1");
            if (tab.getAttribute("aria-current") === "page" && [...titles].some(title =>
              (name === "Tide" || title.textContent?.trim() === name) && title.getClientRects().length)) {
              performance.measure(mark, { start, end: performance.now() });
            } else if (performance.now() - start < 10000) requestAnimationFrame(check);
          };
          requestAnimationFrame(check);
        }, { once: true, capture: true });
      }, { name, mark });
      await button.tap();
      await page.waitForFunction(key => performance.getEntriesByName(key).length > 0, mark, { timeout: 11000 });
      const ms = await page.evaluate(key => Math.round(performance.getEntriesByName(key)[0].duration), mark);
      results.push({ pass, name, ms });
    }
  }
  console.log("PERF_DOCK_TITLES", JSON.stringify(results));
});

test("profiles the Gym plan separately from the first workout log", async ({ page }) => {
  const scripts = () => page.evaluate(() => performance.getEntriesByType("resource")
    .filter(entry => new URL(entry.name).pathname.endsWith(".js"))
    .reduce((bytes, entry) => bytes + (entry as PerformanceResourceTiming).decodedBodySize, 0));
  const start = Date.now();
  await page.goto("/?view=utd#gym");
  const button = page.getByRole("button", { name: /^Past workouts/ });
  await expect(button).toBeVisible();
  const planMs = Date.now() - start;
  const planBytes = await scripts();
  const tap = Date.now();
  await button.tap();
  await expect(page.getByRole("searchbox", { name: "Search workout history" })).toBeVisible();
  console.log("PERF_GYM_OPEN", { planMs, planBytes, logMs: Date.now() - tap, extraBytes: await scripts() - planBytes });
});

for (const tool of [
  { name: "History", url: "/?view=utd#gym", button: /^Past workouts/, target: ".gym-history-search input" },
  { name: "Document", url: "/?view=todo", button: /^Open document$/, target: '[aria-label="Document body"]' },
]) {
  test(`profiles first ${tool.name} from release on a delayed connection`, async ({ page }) => {
    await page.goto(tool.url);
    const button = page.getByRole("button", { name: tool.button });
    await expect(button).toBeVisible();
    await button.scrollIntoViewIfNeeded();
    const rect = await button.boundingBox();
    if (!rect) throw new Error(`${tool.name} is missing`);
    // A cold chunk fetch with 120 ms of latency and a 90 ms press. Playwright's
    // tap releases immediately, so use separate pointer events for this sample.
    await page.route("**/_next/static/chunks/*.js", async route => {
      await new Promise(resolve => setTimeout(resolve, 120));
      await route.continue();
    });
    await button.evaluate((node, selector) => {
      node.addEventListener("pointerdown", () => performance.mark("press"), { once: true });
      node.addEventListener("pointerup", () => {
        performance.mark("release");
        const check = () => {
          if (document.querySelector(selector)?.getClientRects().length) {
            performance.measure("release-to-tool", "release");
          } else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }, { once: true });
    }, tool.target);
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(90);
    await page.mouse.up();
    await expect(page.locator(tool.target)).toBeVisible();
    await page.waitForFunction(() => performance.getEntriesByName("release-to-tool").length > 0);
    console.log("PERF_TOOL_RELEASE", tool.name, await page.evaluate(() => ({
      pressMs: Math.round(performance.measure("press-duration", "press", "release").duration),
      releaseMs: Math.round(performance.getEntriesByName("release-to-tool")[0].duration),
    })));
  });
}
