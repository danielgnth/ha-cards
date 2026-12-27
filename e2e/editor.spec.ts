import { expect, type FrameLocator, type Locator, type Page, test } from "@playwright/test";

interface Sender {
  sendMessagePromise(message: { type: string }): Promise<unknown>;
}

const editor = (page: Page): Locator => page.locator("room-panels-editor");
const preview = (page: Page): FrameLocator => page.frameLocator("rp-editor-preview iframe");
const roomCard = (page: Page, name: string): Locator =>
  editor(page).locator(".room", { hasText: name });

/** Drops something where the upper edge of something else is. */
async function drag(page: Page, source: Locator, target: Locator): Promise<void> {
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("Not visible");
  await page.mouse.move(from.x + 10, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 5, from.y + 10, { steps: 5 });
  await page.mouse.move(to.x + 10, to.y + 4, { steps: 15 });
  await page.waitForTimeout(300);
  await page.mouse.up();
}

const section = (page: Page, kind: string) =>
  editor(page).locator(`rp-editor-section[data-kind="${kind}"]`);
/** A new section is open from the beginning, as there is something to choose first. */
async function customize(page: Page, kind: string, index = 0): Promise<void> {
  const details = section(page, kind).nth(index).locator("details");
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
}
const layoutField = (page: Page, key: string) =>
  editor(page).locator(`rp-editor-layout [data-field="${key}"]`);
const preset = (page: Page, name: string) =>
  editor(page).locator("rp-editor-layout .tiles").getByRole("button", { name, exact: true });
async function customValue(page: Page, value: string) {
  const input = editor(page).locator("rp-editor-layout input");
  if (!(await input.count())) await preset(page, "Custom").click();
  await input.fill(value);
  await input.press("Enter");
}
const panel = (page: Page) => editor(page).locator(".panel-options > summary").click();
const add = (page: Page, kind: string) =>
  editor(page).locator(`.add button[data-kind="${kind}"]`).click();
const sectionTool = (sections: Locator, id: string, name: string) =>
  sections.locator(`li[data-key="${id}"] > .row`).getByRole("button", { name });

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

  await customize(page, "lights");
  const lights = editor(page).locator('rp-editor-items[data-list="lights"]');
  await lights.locator('li[data-key="light.desk"]').getByRole("button", { name: "Remove" }).click();
  await lights
    .locator('li[data-key="light.strip"]')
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
  await customize(page, "scenes");
  const scenes = editor(page).locator('rp-editor-items[data-list="scenes"]');
  await scenes.locator('li[data-key="scene.relaxing"] .main').click();
  await scenes.getByRole("textbox", { name: "Name" }).fill("Cozy");
  await expect(preview(page).locator("rp-scenes button").nth(1)).toHaveText("Cozy");
  await editor(page).locator(".discard").click();
  await expect(preview(page).locator("rp-scenes button").nth(1)).toHaveText("Relaxing");
});

test("colors a scene", async ({ page }, testInfo) => {
  await customize(page, "scenes");
  const scenes = editor(page).locator('rp-editor-items[data-list="scenes"]');
  await scenes.locator('li[data-key="scene.relaxing"] .main').click();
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
  await customize(page, "lights");
  const lights = section(page, "lights").locator("ha-switch");
  await lights.nth(0).click();
  await expect(preview(page).getByRole("button", { name: "All off" })).toHaveCount(0);
  await lights.nth(1).click();
  await expect(preview(page).locator("rp-light-tile")).toHaveCount(0);
  await preview(page).getByRole("button", { name: "Lights" }).click();
  await expect(preview(page).locator("rp-popup rp-light-tile")).not.toHaveCount(0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-lights.png") });
  await preview(page).getByRole("button", { name: "Close", exact: true }).first().click();
  await customize(page, "covers");
  await section(page, "covers").locator("ha-switch").nth(1).click();
  await expect(preview(page).locator("rp-cover-tile")).toHaveCount(0);
  const target = preview(page).locator('[data-reading="target"]');
  await expect(target).toHaveCount(1);
  await customize(page, "climate");
  await section(page, "climate").locator("ha-switch").first().click();
  await expect(target).toHaveCount(0);

  await panel(page);
  await group(page, "language").getByRole("radio", { name: "This room" }).click();
  await group(page, "language").locator("ha-form").click();
  await page.getByText("Deutsch", { exact: true }).last().click();
  await expect(preview(page).getByRole("heading", { name: "Lichtszenen" })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-language.png"), fullPage: true });
  await editor(page).locator(".discard").click();
  await expect(preview(page).getByRole("heading", { name: "Light scenes" })).toBeVisible();
});

test("splits the lights into two sections", async ({ page }, testInfo) => {
  const lighting = editor(page).locator("rp-editor-sections");
  const sections = preview(page).locator("rp-lights");
  await expect(sections).toHaveCount(1);
  const tiles = await sections.locator("rp-light-tile").count();
  await customize(page, "lights");
  await add(page, "lights");
  await customize(page, "lights", 1);
  const second = section(page, "lights").nth(1);
  await second.getByRole("textbox", { name: /^Heading/ }).fill("Corner");
  await second.getByText("Select an entity").click();
  await page
    .getByPlaceholder(/search/i)
    .last()
    .fill("Wall");
  await page.getByText("Wall lamp", { exact: true }).last().click();
  await expect(sections.locator("rp-section h2")).toHaveText(["Lights", "Corner"]);
  await expect(sections.nth(0).locator("rp-light-tile")).toHaveCount(tiles);
  await expect(sections.nth(1).locator("rp-light-tile .name")).toHaveText(["Wall lamp"]);
  await lighting.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-lighting.png"), fullPage: true });

  // Drag a light from one section to the other.
  const lists = lighting.locator('rp-editor-items[data-list="lights"]');
  // Keep the entire gesture clear of the auto-scroll zones at both viewport edges.
  await page.setViewportSize({ width: 1500, height: 1600 });
  await section(page, "lights")
    .first()
    .evaluate((element) => element.scrollIntoView({ block: "start" }));
  await drag(
    page,
    lists.nth(0).locator('li[data-key="light.strip"] .handle'),
    lists.nth(1).locator('li[data-key="switch.wall_lamp"] .handle'),
  );
  await expect(sections.nth(1).locator("rp-light-tile .name")).toHaveText([
    "LED strip",
    "Wall lamp",
  ]);
  await expect(sections.nth(0).locator("rp-light-tile")).toHaveCount(tiles - 1);

  await sectionTool(lighting, "lights-1", "Move up").click();
  await expect(sections.locator("rp-section h2")).toHaveText(["Corner", "Lights"]);
  await editor(page).locator(".discard").click();
  await expect(sections).toHaveCount(1);
});

test("adds a heating section and names both", async ({ page }, testInfo) => {
  const heating = editor(page).locator("rp-editor-sections");
  const headings = preview(page).locator("rp-climate rp-section header button[aria-haspopup]");
  await expect(headings).toHaveText(["Heating"]);
  await customize(page, "climate");
  await heating.getByRole("textbox", { name: /^Heading/ }).fill("Radiator");
  await expect(headings).toHaveText(["Radiator"]);

  await add(page, "climate");
  await customize(page, "climate", 1);
  await expect(section(page, "climate")).toHaveCount(2);
  const second = section(page, "climate").nth(1);
  await second.getByRole("textbox", { name: /^Heading/ }).fill("Floor");
  // Nothing to show yet.
  await expect(headings).toHaveText(["Radiator"]);
  await second.getByText("Select an entity").first().click();
  await page
    .getByPlaceholder(/search/i)
    .last()
    .fill("Floor");
  await page.getByText("Floor heating", { exact: true }).last().click();
  await expect(headings).toHaveText(["Radiator", "Floor"]);
  await heating.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-heating.png"), fullPage: true });

  await sectionTool(heating, "climate-1", "Move up").click();
  await expect(headings).toHaveText(["Floor", "Radiator"]);
  await sectionTool(heating, "climate-1", "Remove").click();
  await expect(headings).toHaveText(["Radiator"]);
  await editor(page).locator(".discard").click();
  await expect(headings).toHaveText(["Heating"]);
});

test("adds an entity with Home Assistant's picker", async ({ page }) => {
  await roomCard(page, "Garden").click();
  await add(page, "lights");
  await customize(page, "lights");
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

test("changes the size of the buttons and tabs", async ({ page }, testInfo) => {
  const height = async (locator: Locator): Promise<number> =>
    locator.evaluate((element) => (element as HTMLElement).offsetHeight);
  const button = preview(page).locator("rp-button-bar button").first();
  const tab = preview(page).locator("rp-tabs button").first();
  expect([await height(button), await height(tab)]).toEqual([32, 36]);
  await panel(page);
  await layoutField(page, "button_size").click();
  await preset(page, "Large").click();
  await expect.poll(() => height(button)).toBe(44);
  await customValue(page, "48");
  await layoutField(page, "tab_size").click();
  await customValue(page, "52");
  await expect.poll(() => height(button)).toBe(48);
  await expect.poll(() => height(tab)).toBe(52);
  // Still in one line, and nothing is cut off.
  const bar = preview(page).locator("rp-button-bar").first();
  expect(await bar.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-sizes.png") });
  await editor(page).locator(".discard").click();
  await expect.poll(() => height(button)).toBe(32);
});

test("sets up notifications and shows a test", async ({ page, context }, testInfo) => {
  const display = await context.newPage();
  await display.goto("/wall/living_room");
  await expect(display.locator("rp-scenes")).toBeVisible();
  await panel(page);
  const card = editor(page).locator('ha-card[data-card="notifications"]');
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("editor-notifications.png"), fullPage: true });
  await card.getByRole("button", { name: "Show a test" }).click();
  await expect(editor(page).getByText("Sent, with the settings")).toBeVisible();
  const shown = display.locator("rp-notification");
  await expect(shown).toContainText("Living room");
  await expect(preview(page).locator("rp-notification")).toHaveCount(0);
  await shown.getByRole("button", { name: "Close" }).click();
  await expect(shown).toHaveCount(0);

  // The global settings have the same, except for what belongs to a single display.
  await card.getByRole("radio", { name: "Global" }).click();
  await expect(card.locator("rp-editor-items")).toHaveCount(0);
  await expect(card.getByText("Speak on this player")).toBeVisible();
  await editor(page).locator(".discard").click();
  await expect(card.locator("li")).toHaveCount(1);

  // The volume only matters if something is spoken.
  await card.getByRole("button", { name: "Custom" }).click();
  await expect(card.getByRole("spinbutton")).toHaveCount(1);
  await card.locator("ha-switch").click();
  await card.getByRole("button", { name: "70 %", exact: true }).click();
  await expect(card.getByRole("spinbutton").last()).toHaveValue("70");
  await page.screenshot({ path: testInfo.outputPath("editor-volume.png"), fullPage: true });
  await editor(page).locator(".discard").click();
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
  await expect(
    editor(page).locator("rp-editor-preview").getByRole("button", { name: "Popup" }),
  ).toBeDisabled();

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
  await customize(page, "status");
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

test("shows read-only bands and opens a popup automatically or manually", async ({ page }) => {
  const side = editor(page).locator("rp-editor-preview");
  const popup = side.getByRole("button", { name: "Popup" });
  const dialog = preview(page).getByRole("dialog");
  await side.getByRole("button", { name: "Spacing" }).click();
  const gap = side.locator(".band.active").first();
  await expect(gap).toHaveText("12 px");
  await expect(gap).toHaveCSS("pointer-events", "none");
  await panel(page);
  await layoutField(page, "popup_spacing").click();
  await expect(dialog).toBeVisible();
  await expect(gap).toHaveText("24 px");
  const aligned = async () => {
    const band = await gap.boundingBox();
    const sheet = await dialog.boundingBox();
    return band && sheet && Math.abs(band.y + band.height - sheet.y) < 1;
  };
  expect(await aligned()).toBe(true);
  await preset(page, "Roomy").click();
  await expect(gap).toHaveText("48 px");
  await expect.poll(aligned).toBe(true);
  await side.locator("select").selectOption("1");
  await expect.poll(aligned).toBe(true);
  await layoutField(page, "tab_size").click();
  await expect(dialog).toHaveCount(0);
  await expect(gap).toHaveText("36 px");
  await popup.click();
  await expect(dialog).toBeVisible();
  await layoutField(page, "clock").click();
  await expect(dialog).toBeVisible();
  await popup.click();
  await expect(dialog).toHaveCount(0);
  await editor(page).locator(".discard").click();
});

test("arranges the sections by dragging and with buttons", async ({ page }) => {
  const layout = editor(page).locator("rp-editor-sections");
  const sections = (side: string): Locator =>
    layout.locator(`rp-editor-list[data-side="${side}"] li[data-key]`);
  const names = (side: string): Promise<(string | null)[]> =>
    sections(side).evaluateAll((items) => items.map((item) => item.getAttribute("data-key")));
  await editor(page)
    .getByRole("combobox")
    .selectOption({ label: "Shelly Wall Display X2 (960 × 480)" });
  const columns = preview(page).locator("rp-room-content .column");
  await expect(columns).toHaveCount(2);
  await expect(columns.nth(0).locator("rp-climate")).toHaveCount(0);

  await layout.scrollIntoViewIfNeeded();

  // Drag the heating to the top of the left column.
  await drag(
    page,
    layout.locator('li[data-key="climate"] .handle'),
    layout.locator('li[data-key="scenes"] .handle'),
  );
  await expect.poll(() => names("left")).toEqual(["climate", "scenes", "lights"]);
  await expect.poll(() => names("right")).toEqual(["covers"]);
  await expect(columns.nth(0).locator("rp-climate")).toHaveCount(1);

  // And back with the button.
  await sectionTool(layout, "climate", "Move to the other column").click();
  await expect.poll(() => names("right")).toEqual(["climate", "covers"]);
  await expect(columns.nth(1).locator("rp-climate")).toHaveCount(1);

  // As wide as both columns, above them.
  await customize(page, "climate");
  await section(page, "climate")
    .getByText(/^Position/)
    .click();
  await page.getByText("Full width, at the top").last().click();
  await expect.poll(() => names("top")).toEqual(["climate"]);
  await expect.poll(() => names("right")).toEqual(["covers"]);
  await editor(page).locator(".discard").click();
  await expect.poll(() => names("right")).toEqual(["covers", "climate"]);
  await expect(columns.nth(0).locator("rp-climate")).toHaveCount(0);
});

const group = (page: Page, name: string): Locator =>
  editor(page).locator(`rp-editor-shared[data-group="${name}"]`);

test("rooms follow the global settings or have their own", async ({ page }, testInfo) => {
  const clock = preview(page).locator("rp-clock");
  // This room has its own setting, the clock is on.
  await expect(clock).toBeVisible();
  await panel(page);
  const own = editor(page).locator('[data-card="layout"]');
  await own.getByRole("radio", { name: "Global" }).click();
  await expect(clock).toHaveCount(0);
  await expect(own.locator("rp-editor-layout")).toHaveCount(0);

  const space = (): Promise<string> =>
    preview(page)
      .locator("rp-room-content .column")
      .first()
      .evaluate((column) => getComputedStyle(column).rowGap);
  expect(await space()).toBe("12px");
  await roomCard(page, "Global settings").click();
  await layoutField(page, "clock").click();
  await preset(page, "Shown").click();
  await layoutField(page, "section_spacing").click();
  await customValue(page, "0");
  await expect.poll(space).toBe("0px");
  await expect(roomCard(page, "Global settings")).toContainText("Not saved");
  await page.screenshot({ path: testInfo.outputPath("global.png"), fullPage: true });
  await editor(page).locator(".save").click();
  await expect(editor(page).getByText("Saved.")).toBeVisible();

  // The room follows, until it gets its own setting, which starts with the same.
  await roomCard(page, "Living room").click();
  await expect(clock).toBeVisible();
  expect(await space()).toBe("0px");
  await panel(page);
  await own.getByRole("radio", { name: "This room" }).click();
  expect(await space()).toBe("0px");
  await customValue(page, "40");
  await expect.poll(space).toBe("40px");
  await page.screenshot({ path: testInfo.outputPath("room.png"), fullPage: true });
  await editor(page).locator(".discard").click();
  await expect.poll(space).toBe("0px");

  // As it was, for the other tests.
  await roomCard(page, "Global settings").click();
  await layoutField(page, "clock").click();
  await preset(page, "Hidden").click();
  await layoutField(page, "section_spacing").click();
  await preset(page, "Normal").click();
  await expect.poll(space).toBe("12px");
  await editor(page).locator(".save").click();
  await expect(editor(page).getByText("Saved.")).toBeVisible();
});

test("tabs and presets are lists like all others", async ({ page }) => {
  await panel(page);
  const tabs = group(page, "tabs");
  const list = tabs.locator("li");
  await expect(list).toHaveCount(1);
  await tabs.locator("rp-editor-list ha-selector").click();
  await page.getByText("Bedroom", { exact: true }).last().click();
  await expect(preview(page).locator("rp-tabs button")).toHaveText(["", "Garden", "Bedroom"]);
  await list.nth(1).getByRole("button", { name: "Move up" }).click();
  await expect(preview(page).locator("rp-tabs button")).toHaveText(["", "Bedroom", "Garden"]);
  await list.first().getByRole("button", { name: "Remove" }).click();
  await expect(preview(page).locator("rp-tabs button")).toHaveText(["", "Garden"]);

  const presets = group(page, "climate_presets").locator("li");
  await expect(presets).toHaveCount(4);
  await presets.first().getByRole("button", { name: "Remove" }).click();
  await expect(preview(page).locator("rp-climate [data-preset]")).toHaveCount(3);
  await editor(page).locator(".discard").click();
  await expect(presets).toHaveCount(4);
});

test("the preview starts over with another room", async ({ page }) => {
  await preview(page).getByRole("button", { name: "Garden" }).click();
  await expect(preview(page).locator("rp-cover-tile .name").first()).toHaveText("Awning");
  // It has the same tab, which must not stay open.
  await roomCard(page, "Bedroom").click();
  await expect(preview(page).locator("rp-lights rp-section h2").first()).toHaveText("Wand");
  // While the same room is edited, it does.
  await preview(page).getByRole("button", { name: "Garden" }).click();
  await expect(preview(page).locator("rp-cover-tile .name").first()).toHaveText("Awning");
  await panel(page);
  await editor(page)
    .locator("rp-editor-form")
    .getByRole("textbox", { name: /^Name/ })
    .fill("Attic");
  await expect(roomCard(page, "Attic")).toContainText("Not saved");
  await page.waitForTimeout(500);
  await expect(preview(page).locator("rp-cover-tile .name").first()).toHaveText("Awning");
  await editor(page).locator(".discard").click();
});

test("the preview shows no other room if it cannot show the chosen one", async ({ page }) => {
  const refuse = (isRefusing: boolean) =>
    editor(page).evaluate((element, isOn) => {
      const { connection } = (element as unknown as { currentHass: { connection: Sender } })
        .currentHass;
      const { sendMessagePromise } = Object.getPrototypeOf(connection) as Sender;
      connection.sendMessagePromise = (message) =>
        isOn && message.type === "room_panels/editor/preview"
          ? Promise.reject(new Error("Refused"))
          : sendMessagePromise.call(connection, message);
    }, isRefusing);
  await refuse(true);
  await roomCard(page, "Garden").click();
  await expect(preview(page).locator("rp-scenes")).toHaveCount(0);
  await refuse(false);
  await roomCard(page, "Living room").click();
  await expect(preview(page).locator("rp-scenes")).toBeVisible();
});

test("the preview keeps its size when Home Assistant puts the editor back", async ({ page }) => {
  await editor(page)
    .locator("rp-editor-preview select")
    .selectOption({ label: "Shelly Wall Display XL (1280 × 800)" });
  await editor(page).evaluate((element) => {
    const { parentElement } = element;
    element.remove();
    parentElement?.append(element);
  });
  const frame = editor(page).locator("rp-editor-preview iframe");
  const width = async () => Math.round((await frame.boundingBox())?.width ?? 0);
  const before = await width();
  // The preview moves below the form, where there is more space.
  await page.setViewportSize({ width: 900, height: 1100 });
  await expect.poll(width).toBeGreaterThan(before);
  await expect(preview(page).locator("rp-scenes")).toBeVisible();
});

test("the preview follows if the editor is taken away just after a choice", async ({ page }) => {
  await roomCard(page, "Garden").evaluate((card: HTMLElement) => {
    card.click();
    const element = (card.getRootNode() as ShadowRoot).host;
    const { parentElement } = element;
    // The card reacts first.
    setTimeout(() => {
      element.remove();
      setTimeout(() => parentElement?.append(element), 1_000);
    }, 50);
  });
  await expect(preview(page).locator("rp-cover-tile .name")).toHaveText(["Awning", "Terrace"]);
});

test("the preview ends its subscriptions when the editor is left", async ({ page }) => {
  const open = new Set<number>();
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      for (const message of [JSON.parse(String(payload))].flat()) {
        if (/^room_panels\/subscribe|^subscribe_entities$/.test(message.type)) open.add(message.id);
        if (message.type === "unsubscribe_events") open.delete(message.subscription);
      }
    }),
  );
  await page.reload();
  await roomCard(page, "Living room").click();
  await expect(preview(page).locator("rp-scenes")).toBeVisible();
  // Home Assistant's own page has some as well.
  const during = open.size;
  await page.getByRole("link", { name: "To-do lists" }).click();
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(() => during - open.size).toBeGreaterThan(0);
  const left = open.size;
  await page.getByRole("link", { name: "Room Panels" }).click();
  await expect(preview(page).locator("rp-covers")).toBeVisible();
  await page.getByRole("link", { name: "To-do lists" }).click();
  // Nothing adds up.
  await expect.poll(() => open.size).toBe(left);
});

test("chooses several areas and follows a section after previewing the difference", async ({
  page,
}, testInfo) => {
  const lights = section(page, "lights");
  const head = editor(page).locator('li[data-key="lights"] > .row');
  await expect(head).toContainText("Chosen one by one");
  await expect(lights.getByRole("button", { name: "Kitchen", exact: true })).toHaveCount(0);
  await customize(page, "lights");
  await lights.getByRole("button", { name: "Kitchen", exact: true }).click();
  await expect(lights.locator(".proposal")).toContainText("Wall lamp");
  await expect(lights.locator(".proposal")).toContainText("Ceiling");
  await lights.getByRole("button", { name: "Follow area" }).click();
  await expect(preview(page).locator("rp-light-tile .name")).toHaveText(["Wall lamp"]);
  await lights.getByRole("button", { name: "Living Room", exact: true }).click();
  await expect(preview(page).locator("rp-light-tile .name")).toHaveText([
    "Wall lamp",
    "Ceiling",
    "LED strip",
  ]);
  await expect(head).toContainText("Kitchen, Living Room");
  await roomCard(page, "Hallway").click();
  await expect(preview(page).locator("rp-climate")).toHaveCount(2);
  for (const width of [1400, 728]) {
    await page.setViewportSize({ width, height: width === 728 ? 1670 : 1100 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath(`sections-${width}.png`), fullPage: true });
  }
});

test("shows one building from outside, with what is around it", async ({ page }, testInfo) => {
  await add(page, "plan");
  const plan = section(page, "plan").last();
  await customize(page, "plan");
  await plan.getByText("Floor plan *").click();
  await page.getByText("Outdoors", { exact: true }).last().click();
  const map = preview(page).locator("rp-area-plan").last();
  const shed = map.locator("rp-floorplan .building-label", { hasText: "Garage" });
  const chip = (name: string) => plan.getByRole("button", { name, exact: true });
  await expect(chip("Outdoors")).toHaveAttribute("aria-pressed", "true");
  await expect(shed).toBeVisible();
  const zoom = () => map.locator("svg.layer").first().getAttribute("viewBox");
  const everything = await zoom();
  await map.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("outdoors.png") });
  await chip("Garage").click();
  await expect(map.locator("h2")).toHaveText("Garage");
  await expect.poll(zoom).toBe("11.5 -2.5 9 11");
  expect(everything).not.toBe("11.5 -2.5 9 11");
  await expect(shed).toBeInViewport();
  await map.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("building.png") });
  await chip("House").click();
  await expect(map.locator("h2")).toHaveText("House");
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath("house.png") });
});
