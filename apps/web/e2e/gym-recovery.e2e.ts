import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Bad signal, a killed app and lost browser storage must not cost a set or a past workout. */
const GYM = "lifeos.profile-state.josh.v1:lifeos.gym.v1";
interface Set { completed: boolean }
interface Workout { id: string; exercises: Array<{ sets: Set[] }> }
interface Gym { history: Workout[]; activeWorkout: Workout | null; recoveredActiveWorkouts?: Workout[] }

const local = (page: Page, key = GYM): Promise<Gym> => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? "null"), key);
const logged = (workout: Workout | null) => workout?.exercises.flatMap(({ sets }) => sets).filter((set) => set.completed).length ?? null;
async function remote(page: Page, workspace: string): Promise<Gym | null> {
  const response = await page.request.get("/api/personal-state/gym", { headers: { "x-lifeos-workspace": workspace } });
  return response.ok() ? (await response.json()).payload : null;
}
const set = (id: string, completed = false, weight = 100) => ({ id, weight, reps: 8, rpe: null, completed, type: "working" });
const past = (count: number) => Array.from({ length: count }, (_, index) => ({
  id: `past-${index}`, routineId: "upper-a", name: `Past ${index}`, notes: "", restSeconds: 90,
  startedAt: new Date(Date.UTC(2026, 10, 20 - index, 15)).toISOString(), endedAt: new Date(Date.UTC(2026, 10, 20 - index, 16)).toISOString(),
  exercises: [{ id: `e${index}`, exerciseId: "bench-press", name: "Bench Press", notes: "", sets: [set(`p${index}`, true)] }],
}));
const gym = (patch = {}) => ({
  version: 1, unit: "lb", routines: [{ id: "upper-a", name: "Upper A", exerciseIds: ["bench-press", "lat-pulldown"], restSeconds: 90 }],
  customExercises: [], activeWorkout: null, history: [], bodyweight: [], location: null, ...patch,
});
const active = (...sets: unknown[]) => ({
  id: "w", name: "Push", startedAt: new Date().toISOString(), notes: "", restSeconds: 90,
  exercises: [{ id: "bench", exerciseId: "bench-press", name: "Bench Press", notes: "", sets }],
});
/** Opens Gym with this saved, and returns the workspace once it is in the cloud. */
async function openSynced(page: Page, state: unknown): Promise<string> {
  await page.goto("/?view=settings");
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [GYM, JSON.stringify(state)]);
  await page.goto("/?view=utd#gym");
  const workspace = (await page.evaluate(() => localStorage.getItem("lifeos.profile-workspace.josh.v1")))!;
  await expect.poll(async () => (await remote(page, workspace))?.history.length, { timeout: 20_000 }).toBe((state as Gym).history.length);
  await page.waitForTimeout(1_500);
  return workspace;
}
async function logSets(page: Page, ...numbers: number[]) {
  for (const number of numbers) {
    await page.getByRole("button", { name: `Log set ${number}` }).click();
    await page.waitForTimeout(600);
  }
}

test("a lost reply and a closed app don't make a phone conflict with itself", async ({ page }) => {
  test.setTimeout(90_000);
  let mode: "ok" | "lose" | "dead" = "ok";
  await page.route("**/api/personal-state/gym", async (route) => {
    if (route.request().method() !== "PUT" || mode === "ok") return route.continue();
    if (mode === "lose") { mode = "dead"; await route.fetch(); }
    return route.abort();
  });
  const workspace = await openSynced(page, gym({ activeWorkout: active(set("a"), set("b"), set("c"), set("d")) }));
  await page.getByRole("button", { name: "Continue" }).click();
  mode = "lose";
  await logSets(page, 1);
  await expect.poll(() => mode, { timeout: 15_000 }).toBe("dead");
  await logSets(page, 2, 3);
  await page.waitForTimeout(6_500);
  await page.goto("about:blank");
  mode = "ok";
  await page.goto("/?view=utd#gym");
  await expect.poll(async () => logged((await remote(page, workspace))!.activeWorkout), { timeout: 20_000 }).toBe(3);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("button", { name: "Merge" })).toHaveCount(0);
  expect(logged((await local(page)).activeWorkout)).toBe(3);
});

test("history comes back when the browser lost it, under a workout started meanwhile", async ({ page }) => {
  test.setTimeout(90_000);
  const workspace = await openSynced(page, gym({ history: past(30) }));
  await page.goto("about:blank");
  await page.goto("/icon.svg");
  await page.evaluate((key) => localStorage.removeItem(key), GYM);
  let slow = true;
  await page.route("**/api/personal-state/gym", async (route) => {
    if (!slow) return route.continue();
    await new Promise((done) => setTimeout(done, 20_000));
    return route.abort().catch(() => undefined);
  });
  await page.goto("/?view=utd#gym");
  await page.getByRole("button", { name: /^Start / }).first().click();
  await page.locator(".focus-dial input[aria-label$=' weight']").fill("100");
  await logSets(page, 1);
  await page.goto("about:blank");
  slow = false;
  await page.goto("/?view=utd#gym");
  await expect.poll(async () => { const cloud = (await remote(page, workspace))!; return [cloud.history.length, logged(cloud.activeWorkout)]; }, { timeout: 20_000 }).toEqual([30, 1]);
  const phone = await local(page);
  expect([phone.history.length, logged(phone.activeWorkout)]).toEqual([30, 1]);
});

test("another phone's different sets: merging keeps both, and the kept copy opens from Simple Gym", async ({ page }) => {
  test.setTimeout(90_000);
  const workspace = await openSynced(page, gym({ activeWorkout: active(set("a"), set("b"), set("c")) }));
  const response = await page.request.get("/api/personal-state/gym", { headers: { "x-lifeos-workspace": workspace } });
  const { revision } = await response.json();
  // The other phone logged the same set with another weight, and one more.
  const other = gym({ history: past(2), activeWorkout: active(set("a", true, 80), set("b"), set("c", true)) });
  await page.request.put("/api/personal-state/gym", { headers: { "x-lifeos-workspace": workspace }, data: { baseRevision: revision, payload: other } });
  await page.getByRole("button", { name: "Continue" }).click();
  await logSets(page, 1, 2);
  await page.getByRole("button", { name: "Merge" }).click({ timeout: 20_000 });
  await expect(page.getByText("An unfinished copy with different sets is kept on the Gym tab.")).toBeVisible();
  expect(logged((await local(page)).activeWorkout)).toBe(3);
  await page.getByRole("button", { name: "OK", exact: true }).click();
  await page.getByRole("button", { name: "Close Gym" }).click();
  const drafts = page.getByRole("region", { name: "Unfinished workouts" });
  await expect(drafts).toContainText("Finish the current workout first");
  await page.screenshot({ path: test.info().outputPath("during.png"), fullPage: true });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Finish workout" }).click();
  await page.waitForTimeout(900);
  await page.locator(".gym-recap").getByRole("button", { name: "Done" }).click();
  await expect(drafts).toContainText("2 sets logged");
  await page.screenshot({ path: test.info().outputPath("after.png"), fullPage: true });
  await drafts.getByRole("button").click();
  await expect(page.getByRole("region", { name: "Active workout" })).toBeVisible();
  expect(logged((await local(page)).activeWorkout)).toBe(2);
});

test("a phone linked just now keeps the workout it logged before the first read", async ({ page }) => {
  test.setTimeout(60_000);
  const workspace = crypto.randomUUID();
  const key = `lifeos.profile-state.josh.linked.${workspace}:lifeos.gym.v1`;
  await page.request.put("/api/personal-state/gym", { headers: { "x-lifeos-workspace": workspace }, data: { baseRevision: 0, payload: gym({ history: past(3) }) } });
  await page.addInitScript((id) => localStorage.setItem("lifeos.profile-workspace.josh.linked.v1", id), workspace);
  let dead = true;
  await page.route("**/api/personal-state/**", async (route) => {
    if (!dead) return route.continue();
    await new Promise((done) => setTimeout(done, 20_000));
    return route.abort().catch(() => undefined);
  });
  await page.goto("/?view=utd#gym");
  await page.getByRole("button", { name: /^Start / }).first().click();
  await page.locator(".focus-dial input[aria-label$=' weight']").fill("100");
  await logSets(page, 1, 2);
  await page.goto("about:blank");
  dead = false;
  await page.goto("/?view=utd#gym");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Merge" }).click({ timeout: 20_000 });
  await expect.poll(async () => { const cloud = (await remote(page, workspace))!; return [cloud.history.length, logged(cloud.activeWorkout)]; }).toEqual([3, 2]);
  const phone = await local(page, key);
  expect([phone.history.length, logged(phone.activeWorkout)]).toEqual([3, 2]);
});
