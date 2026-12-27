import { expect, test } from "@playwright/test";
import { act, openDisplay } from "./display";

test.use({ viewport: { width: 480, height: 480 } });

test("two areas share the shutter controls and have independent heating", async ({
  page,
}, testInfo) => {
  await openDisplay(page, "/wall/hallway");
  const headings = page.locator("rp-climate rp-section header button[aria-haspopup]");
  await expect(headings).toHaveText(["Living Room", "Bedroom"]);
  await expect(page.locator("rp-cover-tile")).toHaveCount(2);
  // The schedule of the development home lowers it at night.
  await act(page, "climate.set_preset_mode", {
    entity_id: "climate.heating",
    preset_mode: "comfort",
  });
  await expect(page.locator('rp-climate [title="Target temperature"]')).toHaveText([
    "→ 21.0 °C",
    "→ 19.0 °C",
  ]);
  await expect(page.locator("rp-climate .card")).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath("two-areas.png") });
  await headings.nth(1).tap();
  await expect(page.getByRole("dialog", { name: "Bedroom" })).toBeVisible();
});

test.afterEach(async ({ page }) => {
  await act(page, "light.turn_on", { entity_id: ["light.ceiling", "light.strip"] });
});

test("a floor switches one room and opens its lights and shutter", async ({ page }, testInfo) => {
  await openDisplay(page, "/wall/downstairs");
  const plan = page.locator("rp-floorplan");
  await expect(plan).toBeVisible();
  await act(page, "light.turn_on", { entity_id: ["light.ceiling", "light.strip"] });
  const living = plan.locator('button[data-room="lounge"]');
  const lights = plan.locator(".light-btn");
  await expect(lights).toHaveCount(3);
  await expect(plan.locator(".light-btn.on[data-entity^='light.']")).toHaveCount(2);
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath("floor.png") });
  await living.tap({ position: { x: 28, y: 28 } });
  await expect(plan.locator(".light-btn.on[data-entity^='light.']")).toHaveCount(0);
  await living.click({ position: { x: 28, y: 28 }, delay: 650 });
  await expect(page.locator("rp-popup rp-light-tile .name")).toHaveText(["Ceiling", "LED strip"]);
  await page.getByRole("button", { name: "Close" }).click();
  await plan.locator('.badge-cluster[data-opening="kitchen_window"]').tap();
  await expect(page.locator("rp-cover-dialog").getByRole("dialog")).toBeVisible();
});

test("a single area receives only its view and switches a single light", async ({
  page,
}, testInfo) => {
  const received: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => received.push(String(payload)));
  });
  await openDisplay(page, "/wall/lounge");
  const plan = page.locator("rp-floorplan");
  await expect(plan.locator(".room-hit")).toHaveCount(1);
  await expect(plan.locator(".light-btn")).toHaveCount(2);
  await expect(page.locator("rp-area-plan rp-section header")).toContainText("Living Room");
  await page.screenshot({ path: testInfo.outputPath("room.png") });
  const frames = received.join("\n");
  expect(frames).toContain("light.ceiling");
  expect(frames).not.toContain("switch.wall_lamp");
  expect(frames).not.toContain("cover.window");
  expect(frames).not.toContain("binary_sensor.kitchen_window");
  await act(page, "light.turn_on", { entity_id: ["light.ceiling", "light.strip"] });
  const ceiling = plan.locator('[data-entity="light.ceiling"]');
  await expect(ceiling).toHaveAttribute("aria-pressed", "true");
  await ceiling.tap();
  await expect(ceiling).toHaveAttribute("aria-pressed", "false");
  await expect(plan.locator('[data-entity="light.strip"]')).toHaveAttribute("aria-pressed", "true");
  await ceiling.click({ delay: 650 });
  await expect(page.getByRole("dialog", { name: "Ceiling" })).toBeVisible();
  await expect(ceiling).toHaveAttribute("aria-pressed", "false");
});

test("a plan for wide displays only is there once two columns fit", async ({ page }, testInfo) => {
  await openDisplay(page, "/wall/landing");
  await expect(page.locator("rp-lights")).toBeVisible();
  await expect(page.locator("rp-area-plan")).toHaveCount(0);
  await page.setViewportSize({ width: 960, height: 480 });
  await expect(page.locator("rp-area-plan rp-floorplan")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("wide.png") });
  await page.setViewportSize({ width: 480, height: 960 });
  await expect(page.locator("rp-area-plan")).toHaveCount(0);
});
