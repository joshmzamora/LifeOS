import type { Page } from "@playwright/test";
import { expect, openDockTab, openDocument, openMoreScreen, openSettingsGroup, startInApp, test, uniqueTitle } from "./fixtures";

async function documentOn(page: Page) {
  await page.goto("/?view=todo");
  await openDocument(page);
  return page.getByRole("textbox", { name: "Document body" });
}

async function write(page: Page, text: string) {
  await page.getByRole("textbox", { name: "Document body" }).fill(text);
  await expect(page.getByRole("button", { name: "Document sync: Saved", exact: true })).toBeVisible();
}

test("pairs independent To Do documents, shows edits both ways and restores the phone's original data", async ({ page: phone, browser, baseURL }) => {
  test.setTimeout(160_000);
  const laptop = await browser.newPage({ baseURL });
  try {
    const originalText = uniqueTitle("Phone reminder");
    const laptopText = uniqueTitle("Course deadline");
    const phoneText = uniqueTitle("Study group");
    await startInApp(laptop);
    for (const page of [laptop, phone]) {
      await page.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "none"));
      await documentOn(page);
      await write(page, page === laptop ? laptopText : originalText);
      await page.goto("/?view=settings");
      await expect(page.locator(".settings-group").first()).toBeVisible();
    }
    const key = "lifeos.profile-workspace.none.v1";
    const source = await laptop.evaluate(key => localStorage.getItem(key), key);
    const original = await phone.evaluate(key => localStorage.getItem(key), key);
    expect(source).toBeTruthy();
    expect(original).not.toBe(source);
    const format = laptop.getByLabel("Time format");
    await openSettingsGroup(laptop, "Advanced");
    await format.selectOption("24-hour");
    async function remoteFormat() {
      const response = await laptop.request.get("/api/personal-state/preferences", { headers: { "x-lifeos-workspace": source! } });
      return response.ok() ? (await response.json()).payload.timeFormat : null;
    }
    await expect.poll(remoteFormat, { timeout: 20_000 }).toBe("24-hour");
    await openSettingsGroup(laptop, "Use Pod on another device");
    await laptop.getByRole("button", { name: "Create a code" }).click();
    const invitation = await laptop.getByRole("textbox", { name: "Private pairing link" }).inputValue();
    const code = new URLSearchParams(new URL(invitation).hash.slice(1)).get("pair");
    expect(code).toBeTruthy();
    const wrongProfile = await phone.request.post("/api/device-link", { data: { action: "redeem", profile: "joel", code } });
    expect(wrongProfile.status()).toBe(404);
    await phone.goto(invitation);
    await expect(phone.getByLabel("Pairing code")).toHaveValue(code!);
    await phone.getByRole("button", { name: "Link", exact: true }).click();
    await expect(phone).not.toHaveURL(/view=settings/);
    await expect(await documentOn(phone)).toHaveText(laptopText);
    const laptopDocument = await documentOn(laptop);
    await write(phone, phoneText);
    await expect(laptopDocument).toHaveText(phoneText, { timeout: 20000 });
    await phone.goto("/?view=settings");
    await openSettingsGroup(phone, "Advanced");
    await expect(phone.getByLabel("Time format")).toHaveValue("24-hour");
    const replay = await phone.request.post("/api/device-link", { data: { action: "redeem", profile: "none", code } });
    expect(replay.status()).toBe(404);
    await phone.getByLabel("Time format").selectOption("12-hour");
    await expect.poll(remoteFormat, { timeout: 20_000 }).toBe("12-hour");
    await laptop.goto("/?view=settings");
    await openSettingsGroup(laptop, "Advanced");
    await expect(format).toHaveValue("12-hour");
    await openSettingsGroup(phone, "Use Pod on another device");
    await phone.getByRole("button", { name: "Unlink" }).click();
    await expect(phone).not.toHaveURL(/view=settings/);
    await expect(await documentOn(phone)).toHaveText(originalText);
    expect(await phone.evaluate(key => localStorage.getItem(key), key)).toBe(original);
  } finally {
    await laptop.close();
  }
});

for (const [id, name] of [["josh", "Josh"], ["joel", "Joel"], ["arav", "Arav"], ["none", null]] as const) {
  test(`a pairing link joins ${name ?? "a visitor"}'s workspace on a phone that never opened Pod`, async ({ page, browser, baseURL }) => {
    await page.addInitScript((profile) => localStorage.setItem("lifeos.personal-profile.v1", profile), id);
    await page.goto("/?view=settings");
    await openSettingsGroup(page, "Use Pod on another device");
    await page.getByRole("button", { name: "Create a code" }).click();
    const invitation = await page.getByRole("textbox", { name: "Private pairing link" }).inputValue();
    const source = await page.evaluate((key) => localStorage.getItem(key), `lifeos.profile-workspace.${id}.v1`);
    const fresh = await browser.newPage({ baseURL });
    try {
      await fresh.goto(invitation);
      const code = new URLSearchParams(new URL(invitation).hash.slice(1)).get("pair")!;
      await expect(fresh.getByLabel("Pairing code")).toHaveValue(code);
      // Opening the link chooses nobody yet.
      await expect(fresh.getByRole("button", { name: "Profile and more, current profile You" })).toBeVisible();
      if (name) await expect(fresh.getByText(`This link is for ${name}.`)).toBeVisible();
      await fresh.getByRole("button", { name: "Link", exact: true }).click();
      await expect(fresh).not.toHaveURL(/view=settings/);
      await expect(fresh.getByRole("button", { name: `Profile and more, current profile ${name ?? "You"}` })).toBeVisible();
      const saved = await fresh.evaluate((profile) => ({
        choice: localStorage.getItem("lifeos.personal-profile.v1"),
        linked: localStorage.getItem(`lifeos.profile-workspace.${profile}.linked.v1`),
        own: localStorage.getItem(`lifeos.profile-workspace.${profile}.v1`),
        guest: localStorage.getItem("lifeos.profile-workspace.none.v1"),
      }), id);
      expect(saved).toMatchObject({ choice: id, linked: source });
      if (name) expect(saved.own).not.toBe(saved.guest);
    } finally {
      await fresh.close();
    }
  });
}

test("a pairing code is still there after someone new chooses their profile", async ({ page, browser, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "joel"));
  await page.goto("/?view=settings");
  await openSettingsGroup(page, "Use Pod on another device");
  await page.getByRole("button", { name: "Create a code" }).click();
  // Links made by an older version don't say whose they are.
  const invitation = (await page.getByRole("textbox", { name: "Private pairing link" }).inputValue()).replace(/&profile=.*/, "");
  const fresh = await browser.newPage({ baseURL });
  try {
    await fresh.goto(invitation);
    await fresh.getByRole("button", { name: "Link", exact: true }).click();
    await expect(fresh.getByText("for a different profile")).toBeVisible();
    // The profile button hides while the page is scrolled down.
    await fresh.evaluate(() => { window.scrollTo(0, 0); document.querySelector(".workspace")?.scrollTo(0, 0); });
    await fresh.getByRole("button", { name: "Profile and more, current profile You" }).click();
    await fresh.getByRole("button", { name: "I live here" }).click();
    await fresh.getByRole("button", { name: "Joel", exact: true }).click();
    await expect(fresh.getByRole("button", { name: "Profile and more, current profile Joel" })).toBeVisible();
    await expect(fresh.getByLabel("Pairing code")).toHaveValue(new URLSearchParams(new URL(invitation).hash.slice(1)).get("pair")!);
    await fresh.getByRole("button", { name: "Link", exact: true }).click();
    await expect(fresh).not.toHaveURL(/view=settings/);
    expect(await fresh.evaluate(() => localStorage.getItem("lifeos.profile-workspace.joel.linked.v1"))).toBeTruthy();
  } finally {
    await fresh.close();
  }
});

test.describe("Unlinking with changes that haven't been sent", () => {
  test.setTimeout(120_000);
  let source: string;
  let newCode: () => Promise<string>;
  let closeLaptop: () => Promise<void>;

  async function link(phone: Page) {
    await phone.goto(await newCode());
    await phone.getByRole("button", { name: "Link", exact: true }).click();
    await expect(phone).not.toHaveURL(/view=settings/, { timeout: 15_000 });
    expect(await phone.evaluate(() => localStorage.getItem("lifeos.profile-workspace.josh.linked.v1"))).toBe(source);
  }
  async function openLinkSettings(phone: Page) {
    await openMoreScreen(phone, "Settings");
    await openSettingsGroup(phone, "Use Pod on another device");
  }
  const read = async (phone: Page, path: string) => {
    const response = await phone.request.get(path, { headers: { "x-lifeos-workspace": source, "x-lifeos-profile": "josh" } });
    return response.ok() ? await response.json() : null;
  };
  const unlinked = (phone: Page) => expect.poll(() => phone.evaluate(() => localStorage.getItem("lifeos.profile-workspace.josh.linked.v1")).catch(() => "loading")).toBeNull();
  const question = (phone: Page) => phone.getByRole("alertdialog", { name: "Some changes may not be sent yet" });

  test.beforeEach(async ({ browser, baseURL }) => {
    const laptop = await browser.newPage({ baseURL });
    closeLaptop = () => laptop.close();
    await startInApp(laptop);
    await laptop.goto("/?view=settings");
    await openSettingsGroup(laptop, "Use Pod on another device");
    newCode = async () => {
      const issued = laptop.waitForResponse("**/api/device-link");
      await laptop.getByRole("button", { name: "Create a code" }).click();
      const { code } = await (await issued).json() as { code: string };
      const invitation = laptop.getByRole("textbox", { name: "Private pairing link" });
      await expect(invitation).toHaveValue(new RegExp(code));
      return invitation.inputValue();
    };
    await expect.poll(() => laptop.evaluate(() => localStorage.getItem("lifeos.profile-workspace.josh.v1"))).toBeTruthy();
    source = (await laptop.evaluate(() => localStorage.getItem("lifeos.profile-workspace.josh.v1")))!;
  });
  test.afterEach(async () => { await closeLaptop(); });

  test("asks first, then sends a workout, its XP and a task before leaving", async ({ page: phone }) => {
    await link(phone);
    await openDockTab(phone, "Gym");
    await expect(phone.getByRole("button", { name: "Start Upper A", exact: true })).toBeVisible();
    await phone.route("**/api/**", (route) => route.abort());

    await phone.getByRole("button", { name: "Start Upper A", exact: true }).click();
    const log = phone.getByRole("region", { name: "Active workout" });
    await log.getByLabel("Smith Bench Press weight").fill("95");
    await log.getByLabel("Smith Bench Press reps").fill("8");
    await log.getByRole("button", { name: "Log set 1" }).click();
    await phone.waitForTimeout(600);
    await phone.getByRole("button", { name: "Finish early" }).click();
    await phone.getByRole("alertdialog").getByRole("button", { name: "Finish workout" }).click();
    await phone.waitForTimeout(700);
    await phone.locator(".gym-recap").getByRole("button", { name: "Done" }).click();
    await phone.evaluate(() => window.scrollTo(0, 0));
    await openMoreScreen(phone, "To Do");
    const title = uniqueTitle("Before unlinking");
    const entry = phone.getByRole("textbox", { name: "Add task to Personal" });
    await entry.fill(title);
    await entry.press("Enter");
    await expect(phone.getByText(title)).toBeVisible();
    await phone.getByRole("button", { name: "Back" }).first().click();

    await openLinkSettings(phone);
    await phone.getByRole("button", { name: "Unlink" }).click();
    await expect(question(phone)).toBeVisible({ timeout: 15_000 });
    await question(phone).getByRole("button", { name: "Stay linked" }).click();
    await expect(question(phone)).toHaveCount(0);
    await expect(phone).toHaveURL(/view=settings/);
    expect((await read(phone, "/api/personal-state/gym"))?.payload.history ?? []).toHaveLength(0);

    await phone.unroute("**/api/**");
    await phone.getByRole("button", { name: "Unlink" }).click();
    await unlinked(phone);
    const { history } = (await read(phone, "/api/personal-state/gym")).payload as { history: Array<{ id: string }> };
    expect(history).toHaveLength(1);
    const suite = await read(phone, "/api/shared-suite");
    expect(suite.xpEvents.filter((event: { refId?: string }) => event.refId === history[0].id)).toHaveLength(1);
    expect(JSON.stringify(await read(phone, "/api/shared-todos"))).toContain(title);
  });

  test("sends a setting changed a moment before, without asking", async ({ page: phone }) => {
    await link(phone);
    await openMoreScreen(phone, "Settings");
    await openSettingsGroup(phone, "Advanced");
    await phone.getByLabel("Time format").selectOption("24-hour");
    await openSettingsGroup(phone, "Use Pod on another device");
    await phone.getByRole("button", { name: "Unlink" }).click();
    await unlinked(phone);
    expect((await read(phone, "/api/personal-state/preferences")).payload.timeFormat).toBe("24-hour");
  });

  test("Unlink anyway keeps the changes and sends them after linking again", async ({ page: phone }) => {
    await link(phone);
    await openMoreScreen(phone, "Settings");
    await phone.route("**/api/**", (route) => route.abort());
    await openSettingsGroup(phone, "Advanced");
    await phone.getByLabel("Time format").selectOption("24-hour");
    await openSettingsGroup(phone, "Use Pod on another device");
    await phone.getByRole("button", { name: "Unlink" }).click();
    await question(phone).getByRole("button", { name: "Unlink anyway" }).click({ timeout: 15_000 });
    await unlinked(phone);
    await phone.unroute("**/api/**");
    await phone.goto("/?view=settings");
    await openSettingsGroup(phone, "Advanced");
    await expect(phone.getByLabel("Time format")).toHaveValue("12-hour");
    expect((await read(phone, "/api/personal-state/preferences"))?.payload.timeFormat).not.toBe("24-hour");

    await link(phone);
    await expect.poll(async () => (await read(phone, "/api/personal-state/preferences")).payload.timeFormat, { timeout: 15_000 }).toBe("24-hour");
  });

  test("Link asks too, before it uses the code", async ({ page: phone }) => {
    await phone.goto(await newCode());
    await expect(phone.getByLabel("Pairing code")).not.toHaveValue("");
    const own = await phone.evaluate(() => localStorage.getItem("lifeos.profile-workspace.josh.v1"));
    await phone.route(/\/api\/(?!device-link)/, (route) => route.abort());
    await openSettingsGroup(phone, "Advanced");
    await phone.getByLabel("Time format").selectOption("24-hour");
    await openSettingsGroup(phone, "Use Pod on another device");
    await phone.getByRole("button", { name: "Link", exact: true }).click();
    await question(phone).getByRole("button", { name: "Not now" }).click({ timeout: 15_000 });
    await phone.unroute(/\/api\/(?!device-link)/);
    await phone.getByRole("button", { name: "Link", exact: true }).click();
    await expect(phone).not.toHaveURL(/view=settings/, { timeout: 15_000 });
    expect(await phone.evaluate(() => localStorage.getItem("lifeos.profile-workspace.josh.linked.v1"))).toBe(source);
    const saved = await phone.request.get("/api/personal-state/preferences", { headers: { "x-lifeos-workspace": own! } });
    expect((await saved.json()).payload.timeFormat).toBe("24-hour");
  });

  test("sends document writing left from an earlier launch", async ({ page: phone, browser, baseURL }) => {
    await link(phone);
    await documentOn(phone);
    await expect(phone.getByRole("button", { name: "Document sync: Saved", exact: true })).toBeVisible();
    await phone.route("**/api/**", (route) => route.abort());
    const text = uniqueTitle("Written without signal");
    await phone.getByRole("textbox", { name: "Document body" }).fill(text);
    await phone.waitForTimeout(500);
    await phone.goto("/?view=settings");
    await openSettingsGroup(phone, "Use Pod on another device");
    await phone.getByRole("button", { name: "Unlink" }).click();
    await question(phone).getByRole("button", { name: "Stay linked" }).click({ timeout: 15_000 });
    await phone.unroute("**/api/**");
    await phone.getByRole("button", { name: "Unlink" }).click();
    await unlinked(phone);

    const other = await browser.newPage({ baseURL });
    try {
      await startInApp(other);
      await link(other);
      await expect(await documentOn(other)).toContainText(text);
    } finally { await other.close(); }
  });
});
