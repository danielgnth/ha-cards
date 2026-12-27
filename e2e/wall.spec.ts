import { expect, type Locator, type Page, test, type WebSocket } from "@playwright/test";
import { act, openDisplay } from "./display";

const WALL = "/wall/living_room";

/** Everything Home Assistant sends to the page, as text. */
function recordFrames(page: Page): string[] {
  const frames: string[] = [];
  page.on("websocket", (socket: WebSocket) => {
    socket.on("framereceived", ({ payload }) => frames.push(String(payload)));
  });
  return frames;
}

test.beforeEach(async ({ page }) => {
  await openDisplay(page, WALL);
  await expect(page.locator("rp-scenes")).toBeVisible();
});

test("shows the configured room", async ({ page }) => {
  // The schedule of the development home lowers it at night.
  await act(page, "climate.set_preset_mode", {
    entity_id: "climate.heating",
    preset_mode: "comfort",
  });
  await expect(page.getByRole("heading", { name: "Light scenes" })).toBeVisible();
  await expect(page.locator("rp-scenes button")).toHaveText([
    "On",
    "Relaxing",
    "Night light",
    "Off",
  ]);
  await expect(page.locator("rp-cover-tile .name")).toHaveText(["Window", "Door"]);
  await expect(page.locator('[data-reading="temperature"]')).toHaveText("20.3 °C");
  await expect(page.locator('[data-reading="target"]')).toHaveText("→ 21.0 °C");
  await expect(page.locator('[data-reading="humidity"]')).toHaveText("44%");
});

test("keeps the original columns and spans both with a full-width section", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 960, height: 480 });
  const scenes = page.locator("rp-scenes");
  const lights = page.locator("rp-lights");
  const covers = page.locator("rp-covers");
  const box = (locator: Locator) =>
    locator.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    });
  const original = async () => Promise.all([box(scenes), box(lights), box(covers)]);
  const before = await original();
  expect(before[0]).toMatchObject({ x: 8, y: 44, width: 464 });
  expect(before[2]).toMatchObject({ x: 488, y: 44, width: 464 });
  const editor = await context.newPage();
  await editor.goto("/room-panels");
  await editor.locator('.room[data-key="living_room"]').click();
  const row = editor.locator('rp-editor-section[data-kind="scenes"]');
  const save = editor.locator("room-panels-editor .save");
  await row.locator("summary").click();
  await row.getByText(/^Position/).click();
  await editor.getByText("Full width, at the top").last().click();
  await save.click();
  try {
    await expect.poll(async () => (await box(scenes)).width).toBe(944);
    const top = await box(scenes);
    expect((await box(lights)).y).toBe(top.y + top.height + 12);
    expect((await box(covers)).y).toBe((await box(lights)).y);
    await page.setViewportSize({ width: 480, height: 480 });
    expect((await box(scenes)).width).toBe(464);
    expect((await box(covers)).y).toBeGreaterThan((await box(lights)).y);
  } finally {
    await page.setViewportSize({ width: 960, height: 480 });
    await row.locator("summary").click();
    await row.getByText(/^Position/).click();
    await editor.getByText("Left", { exact: true }).last().click();
    await save.click();
    await expect.poll(original).toEqual(before);
  }
});

test("receives only the entities of the room", async ({ page }) => {
  const frames = recordFrames(page);
  await page.reload();
  await expect(page.locator("rp-scenes")).toBeVisible();
  // The noise sensor changes every second.
  await page.waitForTimeout(3_000);
  const received = frames.join("\n");
  expect(received).toContain("cover.window");
  expect(received).not.toContain("sensor.noise");
  expect(received).not.toContain("sun.sun");
  const before = frames.length;
  await page.waitForTimeout(3_000);
  expect(frames.length - before, "messages while nothing happens in the room").toBe(0);
});

test("activates scenes and remembers the last one", async ({ page }) => {
  // Nothing was activated in this fresh installation.
  await expect(page.locator('rp-scenes [aria-pressed="true"]')).toHaveCount(0);
  const relaxing = page.getByRole("button", { name: "Relaxing" });
  await relaxing.tap();
  await expect(relaxing).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(relaxing).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Off", exact: true }).tap();
  await expect(relaxing).toHaveAttribute("aria-pressed", "false");
});

test("moves one shutter or all of them", async ({ page }) => {
  const [first, second] = [0, 1].map((index) => page.locator("rp-cover-tile").nth(index));
  if (!first || !second) throw new Error("Missing shutters");
  await page.getByRole("button", { name: "Close all" }).tap();
  await expect(first.locator(".status")).toHaveText("Closed");
  await expect(second.locator(".status")).toHaveText("Closed");
  await expect(first.getByRole("button", { name: "Close", exact: true })).toBeDisabled();
  await first.getByRole("button", { name: "Open", exact: true }).tap();
  await expect(first.locator(".status")).toHaveText("Open");
  await expect(second.locator(".status")).toHaveText("Closed");
});

test("stops a moving shutter", async ({ page }, testInfo) => {
  const door = page.locator("rp-cover-tile", { hasText: "Door" });
  await expect(door.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await door.getByRole("button", { name: "Open", exact: true }).tap();
  await expect(door.locator(".status")).toHaveText("Opening");
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: testInfo.outputPath("moving.png") });
  await door.getByRole("button", { name: "Stop" }).tap();
  await expect(door.locator(".status")).toHaveText(/^Open · \d0%/);
  await expect(door.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await door.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(door.locator(".status")).toHaveText("Closed");
});

test("sets the temperature in the popup of the heating", async ({ page }) => {
  await page.locator("rp-climate").getByRole("button", { name: "Eco" }).tap();
  await expect(
    page.locator("rp-climate .card").getByRole("button", { name: "Eco" }),
  ).toHaveAttribute("aria-pressed", "true");
  const sent: string[] = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => sent.push(String(payload))),
  );
  await page.reload();
  await page.locator("rp-climate").getByRole("button", { name: "Heating" }).tap();
  const popup = page.locator("rp-climate-dialog");
  const target = popup.locator(".target");
  await expect(target).toHaveAttribute("aria-label", "18.0 °C");
  await popup.getByRole("button", { name: "Raise temperature" }).tap();
  await popup.getByRole("button", { name: "Raise temperature" }).tap();
  await expect(target).toHaveAttribute("aria-label", "19.0 °C");
  const commands = (): string[] => sent.filter((frame) => frame.includes("set_temperature"));
  await expect.poll(() => commands().length).toBe(1);
  expect(commands()[0]).toContain('"temperature":19');

  await popup.getByRole("radio", { name: "Comfort" }).tap();
  await expect(target).toHaveAttribute("aria-label", "21.0 °C");
  await popup.getByRole("button", { name: "Turn heating off" }).tap();
  await expect(popup.locator(".target")).toHaveText("Off");
  await popup.getByRole("button", { name: "Turn heating on" }).tap();
  await expect(target).toHaveAttribute("aria-label", "21.0 °C");
  await popup.getByRole("button", { name: "Close" }).tap();
  await expect(popup).toHaveCount(0);
});

test("shows several heating sections, each with its own popup", async ({ page }, testInfo) => {
  await page.goto("/wall/bedroom");
  await page.setViewportSize({ width: 960, height: 480 });
  const sections = page.locator("rp-climate");
  await expect(sections.locator("rp-section header button[aria-haspopup]")).toHaveText([
    "Heizkörper",
    "Fußboden",
  ]);
  await sections.nth(1).scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("heating-sections.png") });
  await sections.getByRole("button", { name: "Fußboden" }).tap();
  const popup = page.getByRole("dialog", { name: "Fußboden" });
  await expect(popup).toBeVisible();
  await expect(sections.nth(1).locator("rp-climate-dialog .target")).toHaveAttribute(
    "aria-label",
    "19,0 °C",
  );
});

for (const [width, height] of [
  [480, 480],
  [960, 480],
  [720, 1280],
  [1280, 800],
] as const) {
  test(`turns the dial of the heating at ${width}x${height}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.locator("rp-climate").getByRole("button", { name: "Heating" }).tap();
    const popup = page.locator("rp-climate-dialog");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath(`heating-${width}x${height}.png`) });
    // On short displays, popups use all space but a little at the top.
    const top = (await page.getByRole("dialog").boundingBox())?.y;
    if (height === 480) expect(top).toBe(24);
    // Everything is reachable without scrolling.
    await expect(popup.locator("rp-button-group")).toBeInViewport({ ratio: 1 });
    await expect(popup.getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });

    const box = await popup.locator("rp-dial svg").boundingBox();
    if (!box) throw new Error("Not visible");
    const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;
    // The top is the middle of the range, which is 7 to 35 degrees.
    await page.mouse.click(...at(0.5, 0.047));
    await expect(popup.locator(".target")).toHaveAttribute("aria-label", "21.0 °C");
    // Dragged past the end on the right, it stays at the maximum.
    await page.mouse.move(...at(0.5, 0.047));
    await page.mouse.down();
    await page.mouse.move(...at(0.953, 0.5), { steps: 5 });
    await page.mouse.move(...at(0.7, 0.95), { steps: 5 });
    await expect(popup.locator(".target")).toHaveAttribute("aria-label", "35.0 °C");
    await page.mouse.move(...at(0.047, 0.5), { steps: 8 });
    await page.mouse.up();
    await expect(popup.locator(".target")).toHaveAttribute("aria-label", /^1[12]\.\d °C$/);
  });
}

for (const [width, height] of [
  [480, 480],
  [720, 1280],
  [1280, 800],
] as const) {
  test(`extends and ends a change by hand at ${width}x${height}, without the popup moving`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.locator("rp-climate").getByRole("button", { name: "Heating" }).tap();
    const popup = page.locator("rp-climate-dialog");
    const schedule = popup.locator("rp-thermostat-schedule");
    const end = schedule.getByRole("button", { name: "Back to schedule" });
    // Whatever an earlier test has set.
    if (await end.isVisible()) await end.tap();
    await expect(end).toHaveCount(0);
    await page.waitForTimeout(500);
    const plus = popup.getByRole("button", { name: "Raise temperature" });
    const before = await plus.boundingBox();
    await plus.tap();
    await expect(end).toBeVisible();
    expect(await plus.boundingBox()).toEqual(before);

    const status = schedule.locator(".status");
    const first = await status.textContent();
    await schedule.getByRole("button", { name: "+1 h" }).tap();
    await expect(status).not.toHaveText(first ?? "");
    await end.tap();
    await expect(end).toHaveCount(0);
  });
}

test("shows the time of the home", async ({ page }) => {
  const now = await page.evaluate(() =>
    new Date().toLocaleTimeString("de", {
      timeZone: "Europe/Berlin",
      hour: "2-digit",
      minute: "2-digit",
    }),
  );
  const shown = await page.locator("rp-clock time").textContent();
  const minutes = (time: string | null): number => {
    const [hour = 0, minute = 0] = (time ?? "").split(":").map(Number);
    return hour * 60 + minute;
  };
  expect(Math.abs(minutes(shown) - minutes(now))).toBeLessThanOrEqual(1);
});

const light = (page: Page, name: string): Locator =>
  page.locator("rp-light-tile", { hasText: name });

const openLight = (page: Page, name: string): Promise<void> =>
  light(page, name).getByRole("button").click({ delay: 600 });

test("a tap switches a light, and holding it opens its popup", async ({ page }) => {
  const ceiling = light(page, "Ceiling");
  const button = ceiling.getByRole("button");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await button.tap();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(ceiling).toHaveText("Ceiling");
  await button.tap();
  await expect(ceiling.locator(".status")).toHaveText("71%");
  await expect(page.locator("rp-light-dialog")).toHaveCount(0);

  // With a finger, which stays there while the popup opens under it.
  const box = await button.boundingBox();
  if (!box) throw new Error("Not visible");
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await expect(page.getByRole("dialog", { name: "Ceiling" })).toBeVisible();
  await page.waitForTimeout(400);
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(400);
  await expect(page.getByRole("dialog", { name: "Ceiling" })).toBeVisible();
  await expect(page.locator("rp-light-dialog .state")).toHaveText("71%");
});

test("shows a switch as a light", async ({ page }) => {
  await page.goto("/wall/bedroom");
  const lamp = light(page, "Wall lamp");
  await expect(lamp.getByRole("button", { name: "Wall lamp, Aus" })).toBeVisible();
  await lamp.getByRole("button").tap();
  await expect(lamp.getByRole("button", { name: "Wall lamp, An" })).toBeVisible();
  // The color says it as well, so there is no text for it.
  await expect(lamp).toHaveText("Wall lamp");
  await expect(lamp.locator(".icon")).toHaveCSS("color", "rgb(255, 193, 7)");
  // There is nothing to open, so this is a tap too.
  await lamp.getByRole("button").click({ delay: 600 });
  await expect(lamp.getByRole("button", { name: "Wall lamp, Aus" })).toBeVisible();
  await expect(page.locator("rp-light-dialog")).toHaveCount(0);
});

test("switches only the lights of a section", async ({ page }, testInfo) => {
  await page.goto("/wall/bedroom");
  const sections = page.locator("rp-lights");
  await expect(sections.locator("rp-section h2")).toHaveText(["Wand", "Ambiente"]);
  const on = (index: number): Locator =>
    sections.nth(index).locator('rp-light-tile button[aria-pressed="true"]');
  await sections.nth(0).locator("rp-light-tile button").tap();
  await expect(on(0)).toHaveCount(1);
  await sections.nth(1).getByRole("button", { name: "Alle an" }).tap();
  await expect(on(1)).toHaveCount(2);
  await page.setViewportSize({ width: 960, height: 480 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("light-sections.png") });
  await sections.nth(1).getByRole("button", { name: "Alle aus" }).tap();
  await expect(on(1)).toHaveCount(0);
  await expect(on(0)).toHaveCount(1);
  await sections.nth(0).locator("rp-light-tile button").tap();
  await expect(on(0)).toHaveCount(0);
});

test("switches all lights, in buttons as large as those of the scenes", async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 480 });
  const lights = page.locator("rp-lights");
  const tiles = lights.locator("rp-light-tile button");
  const pressed = lights.locator('rp-light-tile button[aria-pressed="true"]');
  await lights.getByRole("button", { name: "All off" }).tap();
  // How many there are depends on the tests of the editor.
  const count = await tiles.count();
  await expect(pressed).toHaveCount(0);
  await lights.getByRole("button", { name: "All on" }).tap();
  await expect(pressed).toHaveCount(count);
  const height = (await lights.locator("rp-light-tile").first().boundingBox())?.height;
  expect(height).toBe((await page.locator("rp-scenes button").first().boundingBox())?.height);
});

/** Presses in the middle of an element, at a height between 0 (top) and 1. */
async function press(page: Page, target: Locator, height: number, width = 0.5): Promise<void> {
  const box = await target.boundingBox();
  if (!box) throw new Error("Not visible");
  await page.mouse.click(box.x + box.width * width, box.y + box.height * height);
}

// Includes the scaled layouts, in which pointer positions are easy to get wrong.
for (const [width, height] of [
  [480, 480],
  [720, 1280],
  [1280, 800],
] as const) {
  test(`dims a light in its popup at ${width}x${height}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await openLight(page, "Ceiling");
    const popup = page.locator("rp-light-dialog");
    await expect(page.getByRole("dialog", { name: "Ceiling" })).toBeVisible();
    // Let it move in before measuring.
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath(`popup-${width}.png`) });

    // Everything is reachable without scrolling.
    await expect(popup.getByRole("button", { name: "Switch" })).toBeInViewport({ ratio: 1 });
    await press(page, popup.getByRole("slider"), 0.75);
    await expect(popup.locator(".state")).toHaveText(/\b2[56]%/);
    await press(page, popup.getByRole("slider"), 0.29);
    await expect(popup.locator(".state")).toHaveText(/\b7[12]%/);
    await popup.getByRole("button", { name: "Close" }).tap();
    await expect(popup).toHaveCount(0);
    await expect(light(page, "Ceiling").locator(".status")).toHaveText(/\b7[12]%/);
  });
}

for (const [width, height] of [
  [480, 480],
  [960, 480],
  [480, 960],
  [720, 1280],
  [1280, 800],
] as const) {
  test(`positions a shutter in its popup at ${width}x${height}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const tile = page.locator("rp-cover-tile").first();
    await tile.getByRole("button", { name: /^Window/ }).tap();
    const popup = page.locator("rp-cover-dialog");
    await expect(page.getByRole("dialog", { name: "Window" })).toBeVisible();
    await page.waitForTimeout(400);
    expect(await outlined(page)).toEqual([]);
    // Everything is reachable without scrolling.
    await expect(popup.getByRole("button", { name: "Close dialog" })).toBeInViewport({ ratio: 1 });
    await expect(popup.locator(".controls")).toBeInViewport({ ratio: 1 });
    expect(
      await popup.locator(".body").evaluate((body) => body.scrollHeight - body.clientHeight),
    ).toBe(0);

    const positions = popup.getByRole("group", { name: "Position" });
    await expect(positions.getByRole("button")).toHaveText(["75%", "50%", "25%"]);
    await positions.getByRole("button", { name: "75%" }).tap();
    await expect(tile.locator(".status")).toHaveText("Open · 75%");
    await expect(positions.getByRole("button", { name: "75%" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // The edge follows the finger.
    const slider = popup.getByRole("slider", { name: "Position" });
    await page.waitForTimeout(500);
    const box = await slider.boundingBox();
    if (!box) throw new Error("Not visible");
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(x, box.y + box.height * 0.69, { steps: 6 });
    await expect(popup.locator(".state")).toHaveText(/^\s*3[05]%\s*$/);
    await expect(popup.locator(".changed")).toHaveText("Currently 75%");
    const handle = await popup.locator(".handle").boundingBox();
    expect(
      Math.abs((handle?.y ?? 0) + (handle?.height ?? 0) / 2 - (box.y + box.height * 0.69)),
      "distance between finger and edge",
    ).toBeLessThan(8);
    await page.screenshot({ path: testInfo.outputPath(`dragging-${width}x${height}.png`) });
    await page.mouse.up();
    await expect(tile.locator(".status")).toHaveText(/^Open · 3[05]%$/);
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath(`shutter-${width}x${height}.png`) });
    // A tap sends it there.
    await press(page, slider, 0.96);
    await expect(tile.locator(".status")).toHaveText("Closed");

    await popup.getByRole("button", { name: "Open", exact: true }).last().tap();
    await expect(tile.locator(".status")).toHaveText("Open");
    await popup.getByRole("button", { name: "Close dialog" }).tap();
    await expect(popup).toHaveCount(0);
  });
}

test("follows a moving shutter that cannot be sent to a position", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 480, height: 480 });
  await page.getByRole("button", { name: /^Door/ }).tap();
  const popup = page.locator("rp-cover-dialog");
  await expect(page.getByRole("dialog", { name: "Door" })).toBeVisible();
  await expect(popup.getByRole("slider")).toHaveCount(0);
  await expect(popup.getByRole("group")).toHaveCount(0);
  await popup.getByRole("button", { name: "Open", exact: true }).tap();
  await expect(popup.locator(".state")).toHaveText("Open");
  await expect(popup.locator(".changed")).toHaveText(/^Opening · Currently [3-6]0%$/);
  await page.screenshot({ path: testInfo.outputPath("shutter-moving.png") });
  await expect(popup.locator(".changed")).toHaveText(/seconds? ago|Just now/i, { timeout: 10_000 });
  await expect(popup.locator(".state")).toHaveText("Open");
  await expect(popup.getByRole("button", { name: "Open", exact: true })).toBeDisabled();
  await popup.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(popup.locator(".changed")).toHaveText(/seconds? ago|Just now/i, { timeout: 10_000 });
  await expect(popup.locator(".state")).toHaveText("Closed");
});

test("the window never goes back while a slow motor follows", async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 480 });
  await page.getByRole("button", { name: "Garden" }).tap();
  await page.getByRole("button", { name: /^Terrace/ }).tap();
  const popup = page.locator("rp-cover-dialog");
  const slider = popup.getByRole("slider", { name: "Position" });
  await expect(slider).toBeVisible();
  await page.waitForTimeout(500);
  const box = await slider.boundingBox();
  if (!box) throw new Error("Not visible");
  const x = box.x + box.width / 2;
  await page.mouse.move(x, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height * 0.69, { steps: 6 });
  // Where the edge is, in every frame from now on.
  await popup.locator("rp-cover-window").evaluate((element) => {
    const seen: number[] = [];
    Object.assign(window, { edge: seen });
    const look = (): void => {
      const way = element.shadowRoot?.querySelector(".way .cover");
      if (way) seen.push(way.getBoundingClientRect().bottom);
      requestAnimationFrame(look);
    };
    look();
  });
  await page.mouse.up();
  await expect(popup.locator(".changed")).toHaveText("Closing · Currently 75%");
  // It arrives a little off.
  await expect(popup.locator(".state")).toHaveText(/^\s*Open · (29|34)%\s*$/, { timeout: 15_000 });
  const edge = await page.evaluate(() => (window as unknown as { edge: number[] }).edge);
  expect(edge.length).toBeGreaterThan(100);
  expect(Math.max(...edge) - Math.min(...edge)).toBeLessThan(12);
});

/** Elements that show a focus outline, also inside of components. */
function outlined(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const search = (root: Document | ShadowRoot): string[] =>
      [...root.querySelectorAll("*")].flatMap((element) => [
        ...(element.matches(":focus-visible") && getComputedStyle(element).outlineStyle !== "none"
          ? [element.outerHTML.slice(0, 80)]
          : []),
        ...(element.shadowRoot ? search(element.shadowRoot) : []),
      ]);
    return search(document);
  });
}

test("shows focus outlines for keyboards only", async ({ page }) => {
  const popup = page.locator("rp-light-dialog");
  // Like browsers that do not focus a tapped button. They would outline the first
  // button of the popup.
  await light(page, "Ceiling")
    .getByRole("button")
    .evaluate((button: HTMLElement) => button.dispatchEvent(new Event("contextmenu")));
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(400);
  expect(await outlined(page), "after opening").toEqual([]);
  await popup.getByRole("button", { name: "Close" }).tap();
  await expect(popup).toHaveCount(0);
  expect(await outlined(page), "after closing").toEqual([]);

  await page.keyboard.press("Tab");
  expect(await outlined(page), "with a keyboard").toHaveLength(1);
});

test("closes the popup next to it, with Escape and by pulling it down", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 1280 });
  const popup = page.getByRole("dialog");
  const open = async (): Promise<void> => {
    await openLight(page, "Ceiling");
    await expect(popup).toBeVisible();
    await page.waitForTimeout(400);
  };
  await open();
  await page.mouse.click(300, 100);
  await expect(popup).toBeHidden();
  await open();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  // At its title, and in its content, also when that begins on a button.
  const content = page.locator("rp-light-dialog");
  const places = [
    popup.getByRole("heading"),
    content.locator(".state"),
    content.getByRole("button", { name: "Switch" }),
  ];
  for (const place of places) {
    await open();
    await swipe(page, place, 200);
    await expect(popup).toBeHidden();
  }
  await expect(light(page, "Ceiling").locator(".status")).toHaveText(/%$/);

  // A slider keeps the finger to itself, and a short pull springs back.
  await open();
  await swipe(page, content.getByRole("slider"), 200);
  await swipe(page, popup.getByRole("heading"), 30, 40);
  await page.waitForTimeout(500);
  await expect(popup).toBeVisible();
});

for (const [width, height] of [
  [480, 480],
  [1280, 800],
] as const) {
  test(`closes the popup of a shutter with a swipe at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: /^Window/ }).tap();
    const popup = page.getByRole("dialog", { name: "Window" });
    await expect(popup).toBeVisible();
    await page.waitForTimeout(400);
    await swipe(page, page.locator("rp-cover-dialog .state"), 150);
    await expect(popup).toBeHidden();
  });
}

/** Moves a finger down, as the browser would report it. */
async function swipe(page: Page, from: Locator, distance: number, stepMs = 16): Promise<void> {
  const box = await from.boundingBox();
  if (!box) throw new Error("Not visible");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const client = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", moved = 0) =>
    client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y: y + moved }],
    });
  await touch("touchStart");
  for (let step = 1; step <= 8; step++) {
    await touch("touchMove", (distance * step) / 8);
    await page.waitForTimeout(stepMs);
  }
  await touch("touchEnd");
  await client.detach();
}

test("sets color and color temperature", async ({ page }, testInfo) => {
  await openLight(page, "LED strip");
  const popup = page.locator("rp-light-dialog");
  await popup.getByRole("radio", { name: "Color", exact: true }).tap();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("popup-color.png") });
  const shape = light(page, "LED strip").locator(".icon");
  // Right edge of the wheel: pure red.
  await press(page, popup.getByRole("img", { name: "Color" }), 0.5, 0.98);
  await expect(shape).toHaveCSS("color", /^rgb\(255, \d{1,2}, \d{1,2}\)$/);
  await popup.getByRole("radio", { name: "Color temperature" }).tap();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("popup-kelvin.png") });
  // Bottom: the coldest white.
  await press(page, popup.getByRole("slider"), 0.97);
  await expect(popup.getByRole("slider")).toHaveAttribute("aria-valuetext", /^6[34]\d\d K$/);
  await expect(shape).toHaveCSS("color", /^rgb\(\d+, \d+, 2[0-9]{2}\)$/);
});

test("opens another room through a tab", async ({ page }) => {
  const frames = recordFrames(page);
  await page.reload();
  await page.getByRole("button", { name: "Garden" }).tap();
  await expect(page.locator("rp-cover-tile .name")).toHaveText(["Awning", "Terrace"]);
  await expect(page.locator("rp-scenes")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Garden" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(frames.join("\n")).not.toContain("sensor.noise");

  await page.getByRole("button", { name: "Living room" }).tap();
  await expect(page.locator("rp-cover-tile .name")).toHaveText(["Window", "Door"]);
});

test("shows the shutters in a popup, and all buttons in one line", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 480, height: 480 });
  await page.goto("/wall/bedroom");
  const covers = page.locator("rp-covers");
  const buttons = covers.locator("rp-button-bar button");
  await expect(buttons).toHaveCount(4);
  const tiles = page.locator("rp-cover-tile");
  await expect(tiles).toHaveCount(0);
  for (const [width, height] of [
    [480, 480],
    [360, 480],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath(`collapsed-${width}.png`) });
    const boxes = await buttons.evaluateAll((all) =>
      all.map((button) => button.getBoundingClientRect().toJSON() as DOMRect),
    );
    expect(new Set(boxes.map(({ top }) => top)).size, "lines").toBe(1);
    const right = Math.max(...boxes.map((box) => box.right));
    expect(right, "end of the last button").toBeLessThanOrEqual(width - 8);
  }

  // Even with the largest buttons, each can be reached. Afterwards they get their texts back.
  await page.setViewportSize({ width: 480, height: 480 });
  const texts = await buttons.allInnerTexts();
  const setHeight = (height: string): Promise<void> =>
    page.locator("rp-room .page").evaluate((element, value) => {
      (element as HTMLElement).style.setProperty("--rp-button-height", value);
    }, height);
  await setHeight("72px");
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("collapsed-large.png") });
  await buttons.last().scrollIntoViewIfNeeded();
  await expect(buttons.last()).toBeInViewport({ ratio: 0.99 });
  await setHeight("32px");
  await expect.poll(() => buttons.allInnerTexts()).toEqual(texts);

  await page.setViewportSize({ width: 480, height: 480 });
  await page.getByRole("button", { name: "Halb" }).tap();
  await covers.getByRole("button", { name: "Rollläden", exact: true }).tap();
  await expect(tiles).toHaveCount(2);
  const status = tiles.first().locator(".status");
  await expect(status).toHaveText("Offen · 50\u00a0%");
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("collapsed-popup.png") });
  await tiles.first().locator(".surface").tap();
  const popup = page.getByRole("dialog", { name: "Window" });
  await expect(popup).toBeVisible();
  await page.waitForTimeout(400);
  await swipe(page, page.locator("rp-cover-dialog .state"), 150);
  await expect(popup).toBeHidden();
  // Back in the list.
  await expect(page.getByRole("dialog", { name: "Rollläden" })).toBeVisible();
  await page.getByRole("button", { name: "Schließen", exact: true }).first().tap();
  await expect(tiles).toHaveCount(0);

  // The display stays German, although the garden is English.
  await page.getByRole("button", { name: "Garden" }).tap();
  await expect(page.locator("rp-cover-tile .name")).toHaveText(["Awning", "Terrace"]);
  await expect(page.getByRole("heading", { name: "Rollläden" })).toBeVisible();
  await page.goto("/wall/garden");
  await expect(page.getByRole("heading", { name: "Shutters" })).toBeVisible();
});

test("a page runs actions, and shows the status of the house and cameras", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 480, height: 480 });
  const frames = recordFrames(page);
  await page.goto("/wall/house");
  const guests = page.getByRole("button", { name: "Guest mode" });
  await expect(guests).toHaveAttribute("aria-pressed", "false");
  await guests.tap();
  await expect(guests).toHaveAttribute("aria-pressed", "true");

  const check = (name: string): Locator => page.locator(`rp-status [data-check="${name}"]`);
  await expect(check("batteries").locator(".status")).toHaveText("1 low");
  await expect(check("updates").locator(".status")).toHaveText("1 available");
  await expect(check("alarms").locator(".status")).toHaveText("None");
  const picture = page.locator("rp-camera-tile img");
  await expect
    .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath("page.png"), fullPage: true });

  await check("batteries").tap();
  const list = page.getByRole("dialog", { name: "Batteries" });
  await expect(list).toBeVisible();
  await expect(page.locator("rp-status li")).toHaveText(/Remote battery\s*8%/);
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("page-batteries.png") });
  await page.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(list).toBeHidden();
  // The display only hears about what is low.
  expect(frames.join("\n")).not.toContain("doorbell");

  // This camera has no video, so its pictures are shown.
  await page.locator("rp-camera-tile button").tap();
  const live = page.locator("rp-camera-dialog img");
  await expect(live).toHaveAttribute("src", /camera_proxy_stream/);
  await expect
    .poll(() => live.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("page-camera.png") });
  expect((await page.getByRole("dialog").boundingBox())?.width).toBe(480);
  await page.getByRole("button", { name: "Close", exact: true }).tap();

  // Closes the shutters of all rooms.
  await page.getByRole("button", { name: "Close all shutters" }).tap();
  await page.goto("/wall/living_room");
  await expect(page.locator("rp-cover-tile .status").first()).toHaveText("Closed");
});

test("nothing jumps while rooms are opened", async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 480 });
  // The height of the page and the places of the tabs, in every frame.
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const look = (): void => {
      const room = document.querySelector("rp-room");
      const content = room?.shadowRoot?.querySelector("rp-room-content");
      const tabs = room?.shadowRoot?.querySelector("rp-tabs")?.shadowRoot;
      const places = [...(tabs?.querySelectorAll("button") ?? [])].map(
        (tab) => tab.getBoundingClientRect().x,
      );
      const state = JSON.stringify([content?.getBoundingClientRect().height, places]);
      if (tabs && seen[seen.length - 1] !== state) seen.push(state);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const seen = (): Promise<string[]> =>
    page.evaluate(() => (window as unknown as { seen: string[] }).seen.splice(0));

  await page.reload();
  await expect(page.locator("rp-scenes")).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(await seen(), "after loading").toHaveLength(1);

  for (const name of ["Garden", "Living room"]) {
    await page.getByRole("button", { name }).tap();
    await page.waitForTimeout(1_000);
    // From one room straight to the other, and the tabs stay where they are.
    const states = (await seen()).map((state) => JSON.parse(state));
    expect(states, `after opening ${name}`).toHaveLength(2);
    expect(states[0][0]).not.toBe(states[1][0]);
    expect(states[0][1]).toEqual(states[1][1]);
  }
});

test("needs little space above the sections", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 480, height: 480 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("room.png"), fullPage: true });
  const content = await page.locator("rp-room-content").boundingBox();
  expect(content?.y).toBeLessThanOrEqual(44);
});

test("says so when the room does not exist", async ({ page }) => {
  await page.goto("/wall/nowhere");
  await expect(page.getByText("This room does not exist")).toBeVisible();
});

for (const [name, width, height] of [
  ["shelly-wall-display", 480, 480],
  ["shelly-wall-display-x2-landscape", 960, 480],
  ["shelly-wall-display-x2-portrait", 480, 960],
  ["tall-tablet", 720, 1280],
  ["shelly-wall-display-xl", 1280, 800],
] as const) {
  test(`fits the ${name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
  });
}

test("the doorbell shows the camera, on top of an open popup", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 960, height: 480 });
  await openLight(page, "Ceiling");
  await expect(page.getByRole("dialog", { name: "Ceiling" })).toBeVisible();
  await act(page, "input_button.press", { entity_id: "input_button.doorbell" });
  const bell = page.locator("rp-notification");
  await expect(bell).toContainText("Someone is at the door");
  const isOnTop = (): Promise<boolean> =>
    page
      .locator("rp-notification-center dialog", { has: bell })
      .evaluate((element) => element.matches(":modal"));
  // The popup does not cover it.
  await expect.poll(isOnTop).toBe(true);
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("doorbell-over-popup.png") });
  const picture = bell.locator("rp-camera-tile img");
  await expect
    .poll(() => picture.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await page.screenshot({ path: testInfo.outputPath("doorbell.png") });
  await bell.locator(".content").tap();
  await expect(page.locator("rp-camera-dialog").getByRole("dialog")).toBeVisible();
  expect(await isOnTop()).toBe(false);
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("doorbell-video.png") });
  // Somebody rings again: a tap leads back to the video that is open already.
  await act(page, "input_button.press", { entity_id: "input_button.doorbell" });
  await expect.poll(isOnTop).toBe(true);
  await page.waitForTimeout(400);
  await bell.locator(".content").tap();
  await expect.poll(isOnTop).toBe(false);
  await page.locator("rp-camera-dialog").getByRole("button", { name: "Close" }).tap();
  await expect(page.locator("rp-camera-dialog")).toHaveCount(0);

  // Beside it, a tap leads back to the popup.
  await act(page, "input_button.press", { entity_id: "input_button.doorbell" });
  await expect.poll(isOnTop).toBe(true);
  await page.touchscreen.tap(60, 400);
  await page.getByRole("dialog", { name: "Ceiling" }).getByRole("button", { name: "Close" }).tap();
  await expect(page.getByRole("dialog", { name: "Ceiling" })).toBeHidden();
  await bell.getByRole("button", { name: "Close" }).tap();
  await expect(bell).toHaveCount(0);
});

test("automations show and hide notifications, whatever tab is open", async ({
  page,
}, testInfo) => {
  await page.getByRole("button", { name: "Garden" }).tap();
  await expect(page.locator("rp-cover-tile .name").first()).toHaveText("Awning");
  const show = (data: object): Promise<void> =>
    act(page, "room_panels.notify", { rooms: ["living_room"], speak: false, ...data });
  await show({
    message: "The washing machine is done.",
    id: "laundry",
    icon: "mdi:washing-machine",
  });
  await show({
    title: "Kitchen window",
    message: "Kitchen · Open since 14:32",
    icon: "mdi:window-open-variant",
    color: [66, 165, 245],
    id: "window",
  });
  const shown = page.locator("rp-notification");
  await expect(shown).toHaveCount(2);
  for (const [width, height] of [
    [480, 480],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath(`notifications-${width}.png`) });
    // Rounded, as the page is scaled.
    for (const card of await shown.all()) await expect(card).toBeInViewport({ ratio: 0.99 });
  }
  await act(page, "room_panels.dismiss_notification", { id: "window" });
  await expect(shown).toHaveText(/The washing machine is done/);
  await shown.getByRole("button", { name: "Close" }).tap();
  await expect(shown).toHaveCount(0);
  await page.reload();
  await expect(page.locator("rp-scenes")).toBeVisible();
  await expect(shown).toHaveCount(0);
});
