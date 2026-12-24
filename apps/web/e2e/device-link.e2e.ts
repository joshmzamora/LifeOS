import type { Page } from "@playwright/test";
import { expect, openDocument, openSettingsGroup, startInApp, test, uniqueTitle } from "./fixtures";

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
