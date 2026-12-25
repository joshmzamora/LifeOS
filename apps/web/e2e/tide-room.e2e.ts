import { expect, test } from "./fixtures";

/** Apple's AR viewer can't open here. These check what it needs: the link's shape, the model behind it, and no early download. */
test("Tide in your room is there only with AR, and loads its model only when tapped", async ({ page }) => {
  const models: string[] = [];
  page.on("request", (request) => { if (request.url().includes(".usdz")) models.push(request.url()); });
  await page.goto("/?view=tide", { waitUntil: "networkidle" });
  const link = page.getByRole("link", { name: /in your room/ });
  await page.getByRole("button", { name: "Extras", exact: true }).click();
  await expect(page.getByRole("switch", { name: /^Sounds/ })).toBeVisible();
  await expect(link).toHaveCount(0);

  await page.addInitScript(() => {
    const { supports } = DOMTokenList.prototype;
    DOMTokenList.prototype.supports = function (token) { return token === "ar" || supports.call(this, token); };
  });
  for (const [width, height] of [[402, 874], [320, 568], [844, 390], [568, 320]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/?view=tide", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Extras", exact: true }).click();
    await expect(link).toHaveAttribute("rel", "ar");
    // Every row can be reached and nothing is cut off.
    await page.waitForTimeout(900);
    const spill = await page.evaluate(() => {
      const panel = document.querySelector(".tide-panel")!.getBoundingClientRect();
      const head = document.querySelector("[data-sideways]") ? 0 : document.querySelector(".tide-head")!.getBoundingClientRect().bottom;
      const rows = [...document.querySelectorAll(".tide-extras > li > *")].map((row) => row.getBoundingClientRect());
      return [panel.top < head, panel.bottom > document.querySelector(".mobile-nav-wrap")!.getBoundingClientRect().top, rows.length, rows.some((row) => row.height < 44 || row.bottom > panel.bottom || row.right > panel.right)];
    });
    expect(spill, `${width}x${height}`).toEqual([false, false, 4, false]);
  }
  expect(await link.evaluate((anchor) => [anchor.firstElementChild!.tagName, anchor.childElementCount])).toEqual(["IMG", 2]);
  expect(models).toEqual([]);
  const model = await page.request.get((await link.getAttribute("href"))!);
  expect([model.status(), model.headers()["content-type"]]).toEqual([200, "model/vnd.usdz+zip"]);
});
