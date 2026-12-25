import { expect, type Locator, type Page, test } from "@playwright/test";
import { act, openDisplay } from "./display";

const plan = (page: Page): Locator => page.locator("rp-plan-view");
const lamp = (page: Page, name: string): Locator => plan(page).getByRole("button", { name });

/** Where a cell of the plan is. The one of the garden uses the whole grid. */
async function cell(surface: Locator, x: number, y: number): Promise<{ x: number; y: number }> {
  const box = await surface.boundingBox();
  if (!box) throw new Error("Not visible");
  return { x: box.x + (x / 24) * box.width, y: box.y + (y / 19) * box.height };
}

test.describe("on a display", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 480, height: 480 });
    await openDisplay(page, "/wall/garden");
    await expect(plan(page)).toBeVisible();
    await act(page, "light.turn_on", { entity_id: ["light.strip", "light.desk"] });
    await act(page, "switch.turn_off", { entity_id: "switch.wall_lamp" });
    await expect(lamp(page, "Gate")).toHaveAttribute("aria-pressed", "false");
    await expect(lamp(page, "Flood light")).toHaveAttribute("aria-pressed", "true");
  });

  test("a tap anywhere near a light switches it, and holding opens it", async ({
    page,
  }, testInfo) => {
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath("garden.png") });
    const surface = plan(page).locator(".plan");
    const near = await cell(surface, 18.5, 10.5);
    await page.touchscreen.tap(near.x, near.y);
    await expect(lamp(page, "Gate")).toHaveAttribute("aria-pressed", "true");
    await expect(lamp(page, "Flood light")).toHaveAttribute("aria-pressed", "true");

    const strings = await cell(surface, 10, 8.5);
    await page.mouse.move(strings.x, strings.y);
    await page.mouse.down();
    await expect(page.getByRole("dialog", { name: "String lights" })).toBeVisible();
    await page.mouse.up();
    await expect(lamp(page, "String lights")).toHaveAttribute("aria-pressed", "true");
  });

  test("far from any light, a tap means the area", async ({ page }) => {
    const requests: string[] = [];
    page.on("websocket", (socket) =>
      socket.on("framesent", ({ payload }) => requests.push(String(payload))),
    );
    await page.reload();
    await expect(plan(page)).toBeVisible();
    const patio = await cell(plan(page).locator(".plan"), 4.6, 8.2);
    await page.touchscreen.tap(patio.x, patio.y);
    await expect.poll(() => requests.join()).toContain("script.sun_protection");
    // And nothing at all beside it.
    const lawn = await cell(plan(page).locator(".plan"), 2, 2);
    const before = requests.length;
    await page.touchscreen.tap(lawn.x, lawn.y);
    await page.waitForTimeout(300);
    expect(requests.slice(before).join()).not.toContain("call_service");
  });

  test("a tap switches a whole room of a floor", async ({ page }, testInfo) => {
    await act(page, "light.turn_off", { entity_id: ["light.strip", "light.ceiling"] });
    await page.goto("/wall/house");
    const living = lamp(page, "Living room");
    await expect(living).toHaveAttribute("aria-pressed", "false");
    await living.tap();
    await expect(living).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath("floor.png") });
    await living.click({ delay: 600 });
    const list = page.getByRole("dialog", { name: "Living room" });
    await expect(list).toBeVisible();
    await expect(page.locator("rp-light-plan rp-light-tile")).toHaveCount(2);
    await expect(living).toHaveAttribute("aria-pressed", "true");
  });

  for (const [width, height] of [
    [480, 480],
    [960, 480],
    [1280, 800],
  ] as const) {
    test(`fits into ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await expect(plan(page).locator(".plan")).toBeInViewport({ ratio: 0.99 });
      const isWider = await page.evaluate(() => document.body.scrollWidth > window.innerWidth);
      expect(isWider).toBe(false);
    });
  }
});

test.describe("in the editor", () => {
  const card = (page: Page): Locator => page.locator('ha-card[data-card="plan"]');
  const canvas = (page: Page): Locator => card(page).locator("rp-plan-drawing");
  const preview = (page: Page): Locator =>
    page.frameLocator("rp-editor-preview iframe").locator("rp-plan-view");

  async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
    const [start, end] = [await cell(canvas(page), ...from), await cell(canvas(page), ...to)];
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 5 });
    await page.mouse.up();
  }

  test("draws a plan, and changes it", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1500, height: 1100 });
    await page.goto("/room-panels");
    await page.locator(".room", { hasText: "Living room" }).click({ timeout: 30_000 });
    await card(page).getByRole("button", { name: "Draw a floor plan" }).click();
    // It begins with the lights of the room.
    const names = canvas(page).locator("rp-plan-light .name");
    const count = await names.count();
    expect(count).toBeGreaterThan(1);
    await canvas(page).scrollIntoViewIfNeeded();
    await expect(preview(page).locator("rp-plan-light")).toHaveCount(count);

    // A room in the room, which is a building in the end.
    await card(page).getByRole("button", { name: "Add building" }).click();
    await drag(page, [12, 7], [6, 3]);
    const building = canvas(page).locator(".buildings rect");
    await expect(building).toHaveAttribute("x", "2.2");
    await drag(page, [9.8, 7.8], [12, 9]);
    await expect(building).toHaveAttribute("width", "9.6");
    await card(page)
      .getByRole("textbox", { name: /^Name \(can/ })
      .fill("Chimney");
    await expect(preview(page).getByText("Chimney")).toBeVisible();

    // A light that shines in one direction.
    const [first] = await names.allInnerTexts();
    const icon = await canvas(page).locator("rp-plan-light .icon").first().boundingBox();
    if (!icon) throw new Error("No light");
    await page.mouse.click(icon.x + icon.width / 2, icon.y + icon.height / 2);
    await card(page).getByRole("radio", { name: "One direction" }).click();
    await expect(card(page).locator(".grip")).toHaveCount(3);
    await expect(card(page).getByRole("slider")).toHaveCount(3);
    await page.screenshot({ path: testInfo.outputPath("plan-editor.png"), fullPage: true });
    await card(page).locator(".remove").click();
    await expect(names).toHaveCount(count - 1);
    await expect(names.first()).not.toHaveText(first ?? "");

    await card(page).getByRole("radio", { name: "The whole room" }).click();
    await expect(preview(page).locator("rp-plan-room")).toHaveCount(1);
    await card(page).getByRole("button", { name: "Remove floor plan" }).click();
    await expect(card(page).getByRole("button", { name: "Draw a floor plan" })).toBeVisible();
    await expect(preview(page)).toHaveCount(0);
    await page.locator(".discard").click();
  });
});
