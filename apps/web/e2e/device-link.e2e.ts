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
