import type { Page } from "@playwright/test";
import { expect, test, uniqueTitle } from "./fixtures";

async function addEvent(page: Page, title: string) {
  await page.getByRole("button", { name: /^(Add calendar event|New item)$/ }).filter({ visible: true }).click();
  const editor = page.getByRole("dialog");
  await editor.getByLabel("Title").fill(title);
  await editor.getByLabel("Starts").fill("12:00");
  await editor.getByLabel("Ends").fill("13:00");
  await editor.getByRole("button", { name: "Review event" }).click();
  await editor.getByRole("button", { name: "Save event" }).click();
  await expect(editor).toHaveCount(0);
}

const visibleEvent = (page: Page, title: string) => page.getByText(title, { exact: true }).filter({ visible: true });

test("pairs independent calendars, shows edits both ways and restores the phone's original data", async ({ page: phone, browser, baseURL }) => {
  test.setTimeout(160_000);
  const laptop = await browser.newPage({ baseURL });
  try {
    const originalEvent = uniqueTitle("Phone reminder");
    const laptopEvent = uniqueTitle("Course deadline");
    const phoneEvent = uniqueTitle("Study group");
    for (const page of [laptop, phone]) {
      await page.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "none"));
      await page.goto("/?view=week");
      await addEvent(page, page === laptop ? laptopEvent : originalEvent);
      await page.goto("/?view=settings");
      await expect(page.getByRole("button", { name: "Create pairing code" })).toBeVisible();
    }
    const key = "lifeos.profile-workspace.none.v1";
    const source = await laptop.evaluate(key => localStorage.getItem(key), key);
    const original = await phone.evaluate(key => localStorage.getItem(key), key);
    expect(source).toBeTruthy();
    expect(original).not.toBe(source);
    const format = laptop.getByLabel("Time format");
    await format.selectOption("24-hour");
    async function remoteFormat() {
      const response = await laptop.request.get("/api/personal-state/preferences", { headers: { "x-lifeos-workspace": source! } });
      return response.ok() ? (await response.json()).payload.timeFormat : null;
    }
    await expect.poll(remoteFormat, { timeout: 20_000 }).toBe("24-hour");
    await laptop.getByRole("button", { name: "Create pairing code" }).click();
    const invitation = await laptop.getByRole("textbox", { name: "Private pairing link" }).inputValue();
    const code = new URLSearchParams(new URL(invitation).hash.slice(1)).get("pair");
    expect(code).toBeTruthy();
    const wrongProfile = await phone.request.post("/api/device-link", { data: { action: "redeem", profile: "joel", code } });
    expect(wrongProfile.status()).toBe(404);
    await phone.goto(invitation);
    await expect(phone.getByLabel("Pairing code")).toHaveValue(code!);
    await phone.getByRole("button", { name: "Use this workspace" }).click();
    await expect(phone).toHaveURL(/view=week/);
    await expect(visibleEvent(phone, laptopEvent)).toHaveCount(1);
    await expect(visibleEvent(phone, originalEvent)).toHaveCount(0);
    await laptop.goto("/?view=week");
    await expect(visibleEvent(laptop, laptopEvent)).toHaveCount(1);
    await addEvent(phone, phoneEvent);
    await laptop.bringToFront();
    await expect(visibleEvent(laptop, phoneEvent)).toHaveCount(1, { timeout: 75_000 });
    await laptop.goto("/?view=settings");
    await phone.goto("/?view=settings");
    await expect(phone.getByLabel("Time format")).toHaveValue("24-hour");
    const replay = await phone.request.post("/api/device-link", { data: { action: "redeem", profile: "none", code } });
    expect(replay.status()).toBe(404);
    await phone.getByLabel("Time format").selectOption("12-hour");
    await expect.poll(remoteFormat, { timeout: 20_000 }).toBe("12-hour");
    await laptop.reload();
    await expect(format).toHaveValue("12-hour");
    await phone.getByRole("button", { name: "Return to original workspace" }).click();
    await expect(phone).toHaveURL(/view=week/);
    await expect(visibleEvent(phone, originalEvent)).toHaveCount(1);
    await expect(visibleEvent(phone, laptopEvent)).toHaveCount(0);
    await expect(visibleEvent(phone, phoneEvent)).toHaveCount(0);
    expect(await phone.evaluate(key => localStorage.getItem(key), key)).toBe(original);
  } finally {
    await laptop.close();
  }
});
