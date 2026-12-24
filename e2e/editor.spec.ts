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
  await expect(preview(page).locator("rp-cover-tile .name")).toHaveText(["Awning", "Terrace"]);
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

test("colors a scene", async ({ page }, testInfo) => {
  const scenes = editor(page).locator('rp-editor-items[data-list="scenes"]');
  await scenes.locator('li[data-entity="scene.relaxing"] .text').click();
  const colors = scenes.getByRole("radiogroup", { name: "Color" });
  // It was saved with a color that only looks like this one.
  await expect(colors.getByRole("radio", { name: "Orange" })).toBeChecked();
  await colors.getByRole("radio", { name: "Pink" }).click();
  const icon = preview(page).locator("rp-scenes .icon").nth(1);
  await expect(icon).toHaveCSS("color", "rgb(240, 98, 146)");
  await expect(colors.getByRole("radio", { name: "Pink" })).toBeChecked();
  await colors.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("editor-color.png") });
  await colors.getByRole("radio", { name: "No color" }).click();
  await expect(icon).toHaveCSS("color", "rgb(75, 163, 216)");
  await editor(page).locator(".discard").click();
  await expect(icon).toHaveCSS("color", "rgb(255, 165, 0)");
});

test("changes the language and hides the shutters", async ({ page }, testInfo) => {
  await expect(preview(page).locator("rp-cover-tile")).toHaveCount(2);
  // In the order of the page: sidebar, two for the lights, shutters, heating.
  const switches = editor(page).locator(
    "rp-editor-form ha-card > ha-form ha-switch, .extra ha-switch",
  );
  await switches.nth(1).click();
  await expect(preview(page).getByRole("button", { name: "All off" })).toHaveCount(0);
  await switches.nth(2).click();
  await expect(preview(page).locator("rp-light-tile")).toHaveCount(0);
  await preview(page).getByRole("button", { name: "Lights" }).click();
  await expect(preview(page).locator("rp-popup rp-light-tile")).not.toHaveCount(0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-lights.png") });
  await preview(page).getByRole("button", { name: "Close", exact: true }).first().click();
  await switches.nth(3).click();
  await expect(preview(page).locator("rp-cover-tile")).toHaveCount(0);
  const target = preview(page).locator('[data-reading="target"]');
  await expect(target).toHaveCount(1);
  await switches.nth(4).click();
  await expect(target).toHaveCount(0);

  await group(page, "language").getByRole("radio", { name: "This room" }).click();
  await group(page, "language").locator("ha-form").click();
  await page.getByText("Deutsch", { exact: true }).last().click();
  await expect(preview(page).getByRole("heading", { name: "Lichtszenen" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-language.png"), fullPage: true });
  await editor(page).locator(".discard").click();
  await expect(preview(page).getByRole("heading", { name: "Light scenes" })).toBeVisible();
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
  // Switches count as lights.
  await lights.getByText("Select an entity").click();
  await page
    .getByPlaceholder(/search/i)
    .last()
    .fill("Wall");
  await page.getByText("Wall lamp", { exact: true }).last().click();
  await expect(preview(page).locator("rp-light-tile .name")).toHaveText(["Ceiling", "Wall lamp"]);
  await editor(page).locator(".discard").click();
  await expect(lights.locator("li")).toHaveCount(0);
});

test("creates and deletes a room", async ({ page }) => {
  await editor(page).getByRole("button", { name: "New room" }).click();
  const name = editor(page).locator("rp-editor-form").getByRole("textbox", { name: /^Name/ });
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

test("creates and deletes a page for the house", async ({ page }, testInfo) => {
  await editor(page).getByRole("button", { name: "New page" }).click();
  const form = editor(page).locator("rp-editor-form");
  await expect(form.getByText("Area", { exact: true })).toHaveCount(0);
  // Something is there from the beginning.
  await expect(preview(page).getByText("All lights off")).toBeVisible();
  await form.getByRole("textbox", { name: /^Name/ }).fill("Overview");
  await form.getByText("Lights that are on").click();
  await expect(preview(page).locator('[data-check="lights"]')).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-page.png"), fullPage: true });
  await editor(page).locator(".save").click();
  await expect(editor(page).getByRole("link", { name: /\/wall\/overview$/ })).toBeVisible();

  await editor(page).locator(".delete").click();
  await editor(page).locator(".delete").click();
  await expect(roomCard(page, "Overview")).toHaveCount(0);
});

test("shows the size of the chosen display", async ({ page }, testInfo) => {
  await editor(page)
    .getByRole("combobox")
    .selectOption({ label: "Shelly Wall Display XL (1280 × 800)" });
  const frame = page.locator("rp-editor-preview iframe");
  await expect(frame).toHaveCSS("width", "1280px");
  // Popups stay inside of the display.
  await preview(page).locator("rp-light-tile button").first().click({ delay: 600 });
  await expect(preview(page).getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-popup.png") });
});

test("arranges the sections by dragging and with buttons", async ({ page }) => {
  const layout = editor(page).locator("rp-editor-layout");
  const sections = (side: string): Locator => layout.locator(`ul[data-side="${side}"] li`);
  const names = (side: string): Promise<(string | null)[]> =>
    sections(side).evaluateAll((items) => items.map((item) => item.getAttribute("data-section")));
  await editor(page)
    .getByRole("combobox")
    .selectOption({ label: "Shelly Wall Display X2 (960 × 480)" });
  const columns = preview(page).locator("rp-room-content .column");
  await expect(columns).toHaveCount(2);
  await expect(columns.nth(0).locator("rp-climate")).toHaveCount(0);

  await editor(page)
    .locator('rp-editor-shared[data-group="layout"]')
    .getByRole("radio", { name: "This room" })
    .click();
  await layout.scrollIntoViewIfNeeded();

  // Drag the heating to the top of the left column.
  const from = await layout.locator('li[data-section="climate"] .handle').boundingBox();
  const to = await layout.locator('li[data-section="scenes"] .handle').boundingBox();
  if (!from || !to) throw new Error("Not visible");
  await page.mouse.move(from.x + 40, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + 10, { steps: 5 });
  await page.mouse.move(to.x + 40, to.y + 8, { steps: 15 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await expect.poll(() => names("left")).toEqual(["climate", "scenes", "lights", "actions"]);
  await expect.poll(() => names("right")).toEqual(["covers", "status", "cameras"]);
  await expect(columns.nth(0).locator("rp-climate")).toHaveCount(1);

  // And back with the button.
  await layout
    .locator('li[data-section="climate"]')
    .getByRole("button", { name: "Move to the other column" })
    .click();
  await expect.poll(() => names("right")).toEqual(["climate", "covers", "status", "cameras"]);
  await expect(columns.nth(1).locator("rp-climate")).toHaveCount(1);
  await editor(page).locator(".discard").click();
  await expect(layout).toHaveCount(0);
  await expect(columns.nth(0).locator("rp-climate")).toHaveCount(0);
});

const group = (page: Page, name: string): Locator =>
  editor(page).locator(`rp-editor-shared[data-group="${name}"]`);

test("rooms follow the global settings or have their own", async ({ page }, testInfo) => {
  const clock = preview(page).locator("rp-clock");
  // This room has its own setting, the clock is on.
  await expect(clock).toBeVisible();
  await group(page, "clock").getByRole("radio", { name: "Global" }).click();
  await expect(clock).toHaveCount(0);

  const space = (): Promise<string> =>
    preview(page)
      .locator("rp-room-content .column")
      .first()
      .evaluate((column) => getComputedStyle(column).rowGap);
  expect(await space()).toBe("12px");
  await roomCard(page, "Global settings").click();
  await group(page, "clock").locator("ha-switch").click();
  const spacing = group(page, "spacing").getByRole("slider");
  await spacing.nth(1).focus();
  await page.keyboard.press("Home");
  await expect.poll(space).toBe("0px");
  await expect(roomCard(page, "Global settings")).toContainText("Not saved");
  await page.screenshot({ path: testInfo.outputPath("global.png"), fullPage: true });
  await editor(page).locator(".save").click();
  await expect(editor(page).getByText("Saved.")).toBeVisible();

  // The room follows, until it gets its own setting, which starts with the same.
  await roomCard(page, "Living room").click();
  await expect(clock).toBeVisible();
  expect(await space()).toBe("0px");
  await group(page, "spacing").getByRole("radio", { name: "This room" }).click();
  expect(await space()).toBe("0px");
  await group(page, "spacing").getByRole("slider").nth(1).focus();
  await page.keyboard.press("End");
  await expect.poll(space).toBe("40px");
  await page.screenshot({ path: testInfo.outputPath("room.png"), fullPage: true });
  await editor(page).locator(".discard").click();
  await expect.poll(space).toBe("0px");

  // As it was, for the other tests.
  await roomCard(page, "Global settings").click();
  await group(page, "clock").locator("ha-switch").click();
  await group(page, "spacing").getByRole("slider").nth(1).focus();
  for (let step = 0; step < 6; step++) await page.keyboard.press("ArrowRight");
  await expect.poll(space).toBe("12px");
  await editor(page).locator(".save").click();
  await expect(editor(page).getByText("Saved.")).toBeVisible();
});
