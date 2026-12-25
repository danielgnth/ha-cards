import { expect, test } from "@playwright/test";

test("adds the room as a dashboard to Home Assistant", async ({ page }, testInfo) => {
  await page.goto("/room-living-room");
  const room = page.locator("room-panels-panel rp-room");
  await expect(room.locator("rp-scenes")).toBeVisible({ timeout: 30_000 });
  await expect(room.locator("rp-cover-tile")).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath("dashboard.png") });
});

test("offers the card for regular dashboards", async ({ page }) => {
  await page.goto("/room-living-room");
  await expect(page.locator("rp-scenes")).toBeVisible({ timeout: 30_000 });
  const types = await page.evaluate(() =>
    ((window as { customCards?: { type: string }[] }).customCards ?? []).map(({ type }) => type),
  );
  expect(types).toContain("room-panels-card");
});

test("works when Home Assistant's own scripts arrive last", async ({ page }) => {
  // They replace how elements are registered. Those from before could not be created any more.
  await page.route("**/frontend_latest/app.*.js", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.continue();
  });
  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  for (const [path, element] of [
    ["/room-panels", "rp-editor-preview"],
    ["/room-living-room", "rp-light-tile"],
  ] as const) {
    await page.goto(path);
    await expect(page.locator(element).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("rp-icon svg").first()).toBeVisible();
  }
  // Home Assistant reports the requests that end with a page as well.
  expect(errors.filter((message) => message.includes("constructor"))).toEqual([]);
});
