import { expect, type FrameLocator, type Locator, type Page, test } from "@playwright/test";

const editor = (page: Page): Locator => page.locator("room-panels-editor");
const preview = (page: Page): FrameLocator => page.frameLocator("rp-editor-preview iframe");
const roomCard = (page: Page, name: string): Locator =>
  editor(page).locator(".room", { hasText: name });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await page.goto("/room-panels");
  await expect(editor(page)).toBeVisible({ timeout: 30_000 });
  await roomCard(page, "Living room").click();
  await expect(preview(page).locator("rp-scenes")).toBeVisible();
});

test("previews changes at once and saves them", async ({ page, context }, testInfo) => {
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: testInfo.outputPath("editor.png") });
  const display = await context.newPage();
  await display.goto("/wall/living_room");
  const lightNames = display.locator("rp-light-tile .name");
  await expect(lightNames).toHaveText(["Ceiling", "Desk lamp", "LED strip"]);

  const lights = editor(page).locator('rp-editor-items[data-list="lights"]');
  await lights
    .locator('li[data-entity="light.desk"]')
    .getByRole("button", { name: "Remove" })
    .click();
  await lights
    .locator('li[data-entity="light.strip"]')
    .getByRole("button", { name: "Move up" })
    .click();
  const previewed = preview(page).locator("rp-light-tile .name");
  await expect(previewed).toHaveText(["LED strip", "Ceiling"]);
  // Nothing is saved yet.
  await expect(roomCard(page, "Living room")).toContainText("Not saved");
  await expect(lightNames).toHaveText(["Ceiling", "Desk lamp", "LED strip"]);

  // Switching rooms keeps the changes.
  await roomCard(page, "Garden").click();
  await expect(preview(page).locator("rp-cover-tile .name")).toHaveText(["Awning"]);
  await roomCard(page, "Living room").click();
  await expect(previewed).toHaveText(["LED strip", "Ceiling"]);

  await editor(page).locator(".save").click();
  await expect(editor(page).getByText("Saved.")).toBeVisible();
  // The open display follows without a reload.
  await expect(lightNames).toHaveText(["LED strip", "Ceiling"]);
});

test("renames an entity while typing", async ({ page }) => {
  const scenes = editor(page).locator('rp-editor-items[data-list="scenes"]');
  await scenes.locator('li[data-entity="scene.relaxing"] .text').click();
  await scenes.getByRole("textbox", { name: "Name" }).fill("Cozy");
  await expect(preview(page).locator("rp-scenes button").nth(1)).toHaveText("Cozy");
  await editor(page).locator(".discard").click();
  await expect(preview(page).locator("rp-scenes button").nth(1)).toHaveText("Relaxing");
});

test("adds an entity with Home Assistant's picker", async ({ page }) => {
  await roomCard(page, "Garden").click();
  const lights = editor(page).locator('rp-editor-items[data-list="lights"]');
  await lights.getByText("Select an entity").click();
  await page
    .getByPlaceholder(/search/i)
    .last()
    .fill("Ceil");
  await page.getByText("Ceiling", { exact: true }).last().click();
  await expect(lights.locator("li")).toHaveCount(1);
  await expect(preview(page).locator("rp-light-tile .name")).toHaveText(["Ceiling"]);
  await editor(page).locator(".discard").click();
  await expect(lights.locator("li")).toHaveCount(0);
});

test("creates and deletes a room", async ({ page }) => {
  await editor(page).getByRole("button", { name: "New room" }).click();
  const name = editor(page).locator("rp-editor-form").getByRole("textbox", { name: "Name" });
  await name.fill("Garden");
  await editor(page).locator(".save").click();
  await expect(editor(page).getByText("already is a room")).toBeVisible();
  await name.fill("Guest room");
  await editor(page).locator(".save").click();
  await expect(editor(page).getByRole("link", { name: /\/wall\/guest_room$/ })).toBeVisible();
  await expect(preview(page).getByText("Nothing to control yet")).toBeVisible();

  await editor(page).locator(".delete").click();
  await expect(editor(page).getByText("Really delete?")).toBeVisible();
  await editor(page).locator(".delete").click();
  await expect(roomCard(page, "Guest room")).toHaveCount(0);
});

test("shows the size of the chosen display", async ({ page }, testInfo) => {
  await editor(page)
    .getByRole("combobox")
    .selectOption({ label: "Shelly Wall Display XL (1280 × 800)" });
  const frame = page.locator("rp-editor-preview iframe");
  await expect(frame).toHaveCSS("width", "1280px");
  // Popups stay inside of the display.
  await preview(page).locator("rp-light-tile .surface").first().click();
  await expect(preview(page).getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-popup.png") });
});
