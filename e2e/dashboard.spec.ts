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
