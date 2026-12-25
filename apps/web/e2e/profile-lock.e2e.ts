/**
 * "Lock with Face ID" in Chromium, with its virtual authenticator, against the real Worker.
 * A passkey needs a name and not a number for an address, so these pages use localhost.
 * Arav's list, because the other specs use Josh's and Joel's.
 */
import { chromium, type Browser, type BrowserContext, type CDPSession, type Locator, type Page } from "@playwright/test";
import { expect, openSettingsGroup, startInApp, test, uniqueTitle } from "./fixtures";

const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
let browser: Browser;
let address: string;
test.beforeAll(async ({ baseURL }) => {
  browser = await chromium.launch();
  address = baseURL!.replace("127.0.0.1", "localhost");
});
test.afterAll(async () => { await browser.close(); });

interface Device { page: Page; context: BrowserContext; cdp: CDPSession; authenticator: string }
async function device(options: { phone?: boolean } = {}): Promise<Device> {
  const context = await browser.newContext({ baseURL: address, serviceWorkers: "block", timezoneId: "America/Chicago", ...(options.phone === false ? { viewport: { width: 1280, height: 800 }, userAgent: MAC, hasTouch: false, isMobile: false, deviceScaleFactor: 1 } : { viewport: { width: 402, height: 874 }, userAgent: PHONE, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }) });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.addInitScript(() => localStorage.setItem("lifeos.personal-profile.v1", "arav"));
  await startInApp(page);
  await page.route(/\/api\/(integrations|events|upcoming)\//, (route) => route.fulfill({ status: 503, json: {} }));
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { page, context, cdp, authenticator: authenticatorId };
}
/** What iCloud Keychain does between one person's devices. */
async function syncPasskeys(from: Device, to: Device) {
  const { credentials } = await from.cdp.send("WebAuthn.getCredentials", { authenticatorId: from.authenticator });
  for (const credential of credentials) await to.cdp.send("WebAuthn.addCredential", { authenticatorId: to.authenticator, credential });
}
const sync = (page: Page, text: RegExp) => expect(page.locator(".simple-todo-view_syncStatus")).toHaveText(text, { timeout: 45_000 }); // An open connection notices within a heartbeat.
async function add(page: Page, title: string) {
  const field = page.getByRole("textbox", { name: "Add task to Personal", exact: true });
  await field.fill(title);
  await field.press("Enter");
  await expect(page.getByText(title)).toBeVisible();
}
async function openLock(page: Page) {
  await page.goto("/?view=settings");
  await openSettingsGroup(page, "Lock with Face ID");
}
/** Turns a lock on from this device and returns its recovery code. */
async function setUp({ page }: Device): Promise<string> {
  await openLock(page);
  await page.getByRole("button", { name: "Set up" }).click();
  const code = (await page.getByTestId("recovery-code").textContent())!;
  await page.getByLabel("Last four characters of the code").fill(code.slice(-4).toLowerCase());
  await page.getByRole("button", { name: "I saved it" }).click();
  await expect(page.getByText("Your To Do locks on")).toBeVisible();
  return code;
}
/** Leaves the list open for the next test, whatever this one did. */
async function turnOff({ page }: Device) {
  await openLock(page);
  await page.getByRole("button", { name: "Turn off" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Set up" })).toBeVisible();
}

test("a lock tells the other devices first, then keeps the list for devices that unlock it", async () => {
  test.setTimeout(180_000);
  const [phone, laptop, visitor] = [await device(), await device({ phone: false }), await device()];
  try {
    const [first, waiting, later] = [uniqueTitle("Pack"), uniqueTitle("Call"), uniqueTitle("Buy")];
    await phone.page.goto("/?view=todo");
    await sync(phone.page, /All saved/);
    await add(phone.page, first);
    await sync(phone.page, /All saved/);
    await laptop.page.goto("/?view=todo");
    await expect(laptop.page.getByText(first)).toBeVisible();

    const code = await setUp(phone);
    await laptop.page.reload();
    const banner = laptop.page.getByText(/Arav’s To Do locks with Face ID on .* Asked for on: iPhone\./);
    await expect(banner).toBeVisible();
    // The phone asked, so it isn't warned.
    await expect(phone.page.getByText(/locks with Face ID on/)).toHaveCount(0);

    // Then it starts. The laptop keeps what it has, says why, and holds a change.
    await sync(laptop.page, /Unlock to sync/);
    await expect(banner).toHaveCount(0);
    await expect(laptop.page.getByText(first)).toBeVisible();
    await add(laptop.page, waiting);
    await sync(laptop.page, /Saved on this device · Unlock to sync/);
    await laptop.page.reload();
    await expect(laptop.page.getByText(waiting)).toBeVisible();

    // Someone new sees a locked list, not an empty one.
    await visitor.page.goto("/?view=todo");
    await expect(visitor.page.getByText("This list is locked.")).toBeVisible();
    await expect(visitor.page.getByText(first)).toHaveCount(0);

    // The laptop unlocks with the same passkey, and its change arrives on the phone.
    await syncPasskeys(phone, laptop);
    await laptop.page.locator(".simple-todo-view_syncStatus").click();
    await sync(laptop.page, /All saved/);
    await phone.page.goto("/?view=todo");
    await expect(phone.page.getByText(waiting)).toBeVisible();
    await add(phone.page, later);
    await expect(laptop.page.getByText(later)).toBeVisible();

    // The recovery code works too, then this device can have a passkey of its own.
    await openLock(visitor.page);
    await visitor.page.getByRole("button", { name: "Use recovery code" }).click();
    await visitor.page.getByLabel("Recovery code", { exact: true }).fill(code);
    await visitor.page.getByRole("button", { name: "Unlock", exact: true }).click();
    await expect(visitor.page.getByText("This device is unlocked.")).toBeVisible();
    await visitor.page.getByRole("button", { name: "Add a passkey" }).click();
    await expect(visitor.page.getByRole("list", { name: "Passkeys" }).getByRole("listitem")).toHaveCount(2);

    // Signed out from the phone, the laptop is asked again.
    await openLock(phone.page);
    await phone.page.getByRole("button", { name: /^Sign out Mac/ }).click();
    await sync(laptop.page, /Unlock to sync/);
    await expect(laptop.page.getByText(later)).toBeVisible();

    // Signing out here takes the saved list along.
    await visitor.page.getByRole("button", { name: "Sign out here" }).click();
    await visitor.page.getByRole("alertdialog").getByRole("button", { name: "Sign out" }).click();
    await expect(visitor.page.getByText("This To Do is locked.")).toBeAttached();
    await visitor.page.goto("/?view=todo");
    await expect(visitor.page.getByText("This list is locked.")).toBeVisible();

    await turnOff(phone);
    await visitor.page.reload();
    await expect(visitor.page.getByText(later)).toBeVisible();
  } finally {
    for (const { context } of [phone, laptop, visitor]) await context.close();
  }
});

test("another device can stop a lock before it starts", async () => {
  const [phone, laptop, small] = [await device(), await device({ phone: false }), await device()];
  try {
    await phone.page.goto("/?view=todo");
    await sync(phone.page, /All saved/);
    await setUp(phone);
    await laptop.page.goto("/");
    await expect(laptop.page.getByRole("button", { name: "Stop it" })).toBeVisible();
    // In line with the screen under it; on a small phone its buttons go below the words and clear the profile button.
    const edges = (selector: string) => laptop.page.locator(selector).first().evaluate((element) => { const { left, right } = element.getBoundingClientRect(); return [Math.round(left), Math.round(right)]; });
    const [outer, inner] = [await edges(".app-main > .lifeos-workspace-banner"), await edges(".workspace .view")];
    expect(outer[0]).toBe(inner[0]);
    expect(outer[1] - inner[1]).toBeGreaterThanOrEqual(0);
    expect(outer[1] - inner[1]).toBeLessThan(18); // The screen's own scrollbar.
    await small.page.setViewportSize({ width: 320, height: 640 });
    await small.page.goto("/");
    const notice = small.page.locator(".app-main > .lifeos-workspace-banner");
    await expect(notice).toBeVisible();
    const box = async (part: Locator) => (await part.boundingBox())!;
    const [words, stop, whole, corner] = [await box(notice.locator("span")), await box(notice.getByRole("button", { name: "Stop it" })), await box(notice), await box(small.page.locator(".profile-corner").getByRole("button"))];
    expect(stop.y).toBeGreaterThanOrEqual(words.y + words.height);
    expect(words.width).toBeGreaterThan(190);
    expect(whole.x + whole.width).toBeLessThan(corner.x);
    await laptop.page.getByRole("button", { name: "Stop it" }).click();
    await expect(laptop.page.getByText(/locks with Face ID on/)).toHaveCount(0);
    // The phone that asked hears it on any screen, once. The one that stopped it knows.
    await expect(laptop.page.getByText(/Someone stopped the lock/)).toHaveCount(0);
    await phone.page.goto("/");
    await expect(phone.page.getByText(/Someone stopped the lock on Arav’s To Do, from: Mac\./)).toBeVisible();
    await phone.page.getByRole("button", { name: "OK", exact: true }).click();
    await openLock(phone.page);
    await expect(phone.page.getByText(/A lock was stopped on/)).toBeVisible();
    await expect(phone.page.getByText(/Someone stopped the lock/)).toHaveCount(0);
    await laptop.page.waitForTimeout(15_000);
    await laptop.page.goto("/?view=todo");
    await sync(laptop.page, /All saved/);
  } finally {
    for (const { context } of [phone, laptop, small]) await context.close();
  }
});

test("a device link unlocks another device, sends what waited there, and signing out leaves no copy, also at another address", async ({ baseURL }) => {
  test.setTimeout(120_000);
  const [phone, laptop] = [await device(), await device({ phone: false })];
  try {
    const [title, waiting, later] = [uniqueTitle("Linked"), uniqueTitle("Waiting"), uniqueTitle("Later")];
    await phone.page.goto("/?view=todo");
    await sync(phone.page, /All saved/);
    await add(phone.page, title);
    await sync(phone.page, /All saved/);
    await laptop.page.goto(`${baseURL}/?view=todo`);
    await expect(laptop.page.getByText(title)).toBeVisible();
    await setUp(phone);
    await phone.page.waitForTimeout(15_500);
    await laptop.page.reload();
    await sync(laptop.page, /Unlock to sync/);
    await add(laptop.page, waiting);
    await phone.page.goto("/?view=settings");
    await openSettingsGroup(phone.page, "Use Pod on another device");
    await phone.page.getByRole("button", { name: "Create a code" }).click();
    const link = await phone.page.getByRole("textbox", { name: "Private pairing link" }).inputValue();
    await laptop.page.goto(link.replace(address, baseURL!));
    await laptop.page.getByRole("button", { name: "Link", exact: true }).click();
    // It can't send the change before it is unlocked, so it asks first.
    await laptop.page.getByRole("button", { name: "Link anyway" }).click();
    await expect(laptop.page).not.toHaveURL(/view=settings/);
    await laptop.page.goto(`${baseURL}/?view=todo`);
    await expect(laptop.page.getByText(title)).toBeVisible();
    await expect(laptop.page.getByText(waiting)).toBeVisible();
    await add(laptop.page, later);
    await sync(laptop.page, /All saved/);
    // The cookie is out of reach of scripts.
    expect(await laptop.page.evaluate(() => document.cookie)).not.toContain("unlock");
    await phone.page.goto("/?view=todo");
    await expect(phone.page.getByText(waiting)).toBeVisible();
    await expect(phone.page.getByText(later)).toBeVisible();
    await laptop.page.goto(`${baseURL}/?view=settings`);
    await openSettingsGroup(laptop.page, "Lock with Face ID");
    await laptop.page.getByRole("button", { name: "Sign out here" }).click();
    await laptop.page.getByRole("alertdialog").getByRole("button", { name: "Sign out" }).click();
    await expect(laptop.page.getByText("This To Do is locked.")).toBeAttached();
    expect(await laptop.page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(title);
    await turnOff(phone);
  } finally {
    for (const { context } of [phone, laptop]) await context.close();
  }
});

test("opens at once from saved data without a connection, and keeps a change until it is unlocked", async () => {
  test.setTimeout(120_000);
  const [phone, laptop] = [await device(), await device({ phone: false })];
  try {
    const [saved, offline] = [uniqueTitle("Saved"), uniqueTitle("Offline")];
    await laptop.page.goto("/?view=todo");
    await add(laptop.page, saved);
    await sync(laptop.page, /All saved/);
    await phone.page.goto("/?view=todo");
    await sync(phone.page, /All saved/);
    await setUp(phone);
    await phone.page.waitForTimeout(15_500);
    // The server is out of reach. The page itself comes from the service worker in the installed app.
    await laptop.page.route("**/api/**", (route) => route.abort());
    await laptop.page.goto("/?view=todo");
    await expect(laptop.page.getByText(saved)).toBeVisible();
    await add(laptop.page, offline);
    await sync(laptop.page, /Saved on this device/);
    await laptop.page.unroute("**/api/**");
    await sync(laptop.page, /Unlock to sync/);
    await expect(laptop.page.getByText(offline)).toBeVisible();
    // An app from before the lock sends the same request and also gets a plain "no", so its queue stays.
    await syncPasskeys(phone, laptop);
    await laptop.page.locator(".simple-todo-view_syncStatus").click();
    await sync(laptop.page, /All saved/);
    await phone.page.goto("/?view=todo");
    await expect(phone.page.getByText(offline)).toBeVisible();
    await turnOff(phone);
  } finally {
    for (const { context } of [phone, laptop]) await context.close();
  }
});
