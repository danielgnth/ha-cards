import { expect, type Locator, type Page, test } from "@playwright/test";
import { act } from "./display";

interface Snapshot {
  readonly house: Record<string, unknown>;
  readonly revision: number;
}

const areas = (page: Page): Locator => page.locator("room-panels-areas");
const button = (page: Page, name: string | RegExp): Locator =>
  areas(page).getByRole("button", { name });

async function open(page: Page): Promise<void> {
  await page.goto("/better-areas");
  await expect(areas(page).getByText("Better Areas")).toBeVisible({ timeout: 30_000 });
}

/** Talks to Home Assistant over the connection of the page. */
function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const { hass } = document.querySelector("home-assistant") as never as {
          hass: { connection: { subscribeMessage(on: unknown, message: object): unknown } };
        };
        hass.connection.subscribeMessage(resolve, { type: "room_panels/areas/subscribe" });
      }),
  );
}

async function store(page: Page, changes: Record<string, unknown>): Promise<void> {
  const { house, revision } = await snapshot(page);
  await page.evaluate(
    (message) => {
      const { hass } = document.querySelector("home-assistant") as never as {
        hass: { connection: { sendMessagePromise(message: object): Promise<unknown> } };
      };
      return hass.connection.sendMessagePromise(message);
    },
    { type: "room_panels/areas/save", house: { ...house, ...changes }, revision },
  );
}

const stateOf = (page: Page, entity: string): Promise<{ state: string; preset?: string }> =>
  page.evaluate((id) => {
    const { hass } = document.querySelector("home-assistant") as never as {
      hass: { states: Record<string, { state: string; attributes: { preset_mode?: string } }> };
    };
    const found = hass.states[id];
    return { state: found?.state ?? "missing", preset: found?.attributes.preset_mode ?? "" };
  }, entity);

const EMPTY_SCHEDULE = [
  { id: "normal", name: "Normal", color: null, is_enabled: true, condition: null, rows: {} },
];

let before: Snapshot["house"];
let heating: string | undefined;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await open(page);
  before = (await snapshot(page)).house;
  heating = (await stateOf(page, "climate.heating")).preset;
});

test.afterEach(async ({ page }) => {
  await store(page, before);
  await act(page, "climate.set_preset_mode", {
    entity_id: "climate.heating",
    preset_mode: heating,
  });
});

test("airing restores the shutter when the kitchen window closes", async ({ page }) => {
  const contact = { entity_id: "input_boolean.kitchen_window" };
  const position = async () => Number((await stateOf(page, "input_number.window_position")).state);
  const original = await position();
  const move = (value: number) =>
    act(page, "cover.set_cover_position", { entity_id: "cover.window", position: value });
  await act(page, "input_boolean.turn_off", contact);
  await store(page, {
    plugins: [...(before["plugins"] as string[]), "airing"],
    schedules: EMPTY_SCHEDULE,
  });
  try {
    await move(37);
    await expect.poll(position).toBe(37);
    await act(page, "input_boolean.turn_on", contact);
    await expect.poll(position).toBe(100);
    await act(page, "input_boolean.turn_off", contact);
    await expect.poll(position).toBe(37);
  } finally {
    await act(page, "input_boolean.turn_off", contact);
    await move(original);
  }
});

test("draws walls, divides them into rooms and places a device before choosing it", async ({
  page,
}, testInfo) => {
  await store(page, { groups: [], openings: [], plans: [], trackers: [] });
  await button(page, "Start with an empty floor").click();
  const canvas = areas(page).locator("rp-plan-canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Not visible");
  const click = async (x: number, y: number) => {
    await page.mouse.move(box.x + x, box.y + y, { steps: 4 });
    await page.mouse.down();
    await page.mouse.up();
  };
  const tool = (name: string) =>
    areas(page).getByRole("toolbar", { name: "Edit" }).getByRole("button", { name }).click();

  // The wall tool is chosen already. Clicking the first corner again closes the outline.
  await click(200, 200);
  await click(700, 200);
  await click(700, 550);
  await click(200, 550);
  await click(200, 200);
  await click(450, 200);
  await click(450, 550);
  await page.keyboard.press("Enter");

  await tool("Select");
  await click(320, 380);
  await areas(page).locator('.pick-btn[data-area="living_room"]').click();
  await click(580, 380);
  await areas(page).locator('.pick-btn[data-area="bedroom"]').click();

  await tool("Device");
  await click(320, 460);
  await areas(page)
    .locator("rp-entity-picker")
    .getByRole("option", { name: /Ceiling/ })
    .click();
  await page.screenshot({ path: testInfo.outputPath("editor.png") });

  // Another lamp on the same switch: the light is on the plan already, but can be chosen again.
  await tool("Device");
  await click(320, 300);
  const picker = areas(page).locator("rp-entity-picker");
  await expect(picker.getByText("In Living Room, already on the plan")).toBeVisible();
  await picker.getByRole("option", { name: /Ceiling/ }).click();
  await expect(areas(page).getByText("Switches together with 1 other lamp")).toBeVisible();

  // Nothing is stored before saving.
  expect((await snapshot(page)).house["plans"]).toEqual([]);
  await button(page, "Save").click();
  await expect(button(page, "Save")).toHaveCount(0);
  const [plan] = (await snapshot(page)).house["plans"] as [
    { rooms: { area: string }[]; items: { entity: string }[] },
  ];
  expect(plan.rooms.map(({ area }) => area).sort()).toEqual(["bedroom", "living_room"]);
  expect(plan.items.map(({ entity }) => entity)).toEqual(["light.ceiling", "light.ceiling"]);

  await open(page);
  await expect(areas(page).locator("rp-floorplan").getByText("Living Room")).toBeVisible();
  await button(page, "3D").click();
  await expect(areas(page).locator("rp-house-3d canvas")).toBeVisible();
  await button(page, "2D").click();
});

test("a small roof is no obstacle, buildings turn, and floors begin with the walls below", async ({
  page,
}, testInfo) => {
  const plans = async () =>
    (await snapshot(page)).house as never as {
      buildings: { id: string; angle?: number; roof?: { kind: string } }[];
      plans: { name: string; level: number; walls: object[]; roofs: object[] }[];
    };
  await button(page, "Edit").click();
  const topbar = areas(page).locator("rp-editor-topbar");
  const inspector = areas(page).locator("rp-editor-inspector");
  await topbar.getByRole("button", { name: "Upstairs" }).click();
  await areas(page).getByRole("toolbar").getByRole("button", { name: "Small roof" }).click();
  await areas(page).getByRole("button", { name: "Carport" }).click();
  const lamp = areas(page).locator('rp-plan-canvas [data-hit="item"]').first();
  const box = await lamp.boundingBox();
  if (!box) throw new Error("Not visible");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.click(x, y);
  await expect(inspector.getByText("Support posts")).toBeVisible();
  // What lies below it can still be chosen, and it can be deleted.
  await page.mouse.click(x, y);
  await expect(inspector.getByText("Support posts")).toHaveCount(0);
  await expect(inspector.getByText("Desk").first()).toBeVisible();
  await page.mouse.click(x, y + 40);
  await expect(inspector.getByText("Support posts")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(areas(page).locator('rp-plan-canvas [data-hit="roof"]')).toHaveCount(0);

  await topbar.getByRole("button", { name: "Add", exact: true }).click();
  await topbar.getByRole("menuitem", { name: "Basement" }).click();
  await topbar.getByRole("button", { name: "Add", exact: true }).last().click();
  await inspector.getByRole("button", { name: "Move or turn the building" }).click();
  const angle = inspector.getByRole("spinbutton", { name: /Rotation/ });
  await angle.fill("30");
  await angle.press("Enter");
  const grip = await areas(page).locator('[data-grip="building-turn"] .grip-dot').boundingBox();
  if (!grip) throw new Error("Not visible");
  await page.mouse.move(grip.x + 5, grip.y + 5);
  await page.mouse.down();
  await page.mouse.move(grip.x - 80, grip.y - 30, { steps: 6 });
  await page.mouse.up();
  await expect(angle).not.toHaveValue("30");

  await topbar.getByRole("button", { name: "Roof" }).first().click();
  await expect(areas(page).locator("rp-house-3d canvas")).toBeVisible();
  await areas(page).locator("rp-editor-roof").getByRole("button", { name: "Hip" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath("roof.png") });
  await button(page, "Save").click();
  await expect(button(page, "Save")).toHaveCount(0);
  const { buildings, plans: floors } = await plans();
  expect(buildings[0]?.roof?.kind).toBe("hip");
  expect((buildings[0]?.angle ?? 0) % 15).toBe(0);
  expect(floors.find(({ level }) => level === -1)?.walls.length).toBeGreaterThan(3);
});

test("walls stay straight, balconies and windows change their size, and roofs carry panels", async ({
  page,
}, testInfo) => {
  interface Point {
    x: number;
    y: number;
  }
  interface Floor {
    level: number;
    building: string | null;
    walls: { begin: Point; end: Point }[];
    rooms: { kind: string; railing?: string; outline: Point[] }[];
  }
  const drawn = async () =>
    (await snapshot(page)).house as never as {
      north: number;
      buildings: { roof?: { color?: string; overhang?: number; parts?: { kind: string }[] } }[];
      plans: Floor[];
      openings: { id: string; place?: { width: number } }[];
    };
  const plan = areas(page).locator("rp-plan-canvas");
  const topbar = areas(page).locator("rp-editor-topbar");
  const pull = async (from: Locator, dx: number, dy: number, key?: string) => {
    const box = await from.boundingBox();
    if (!box) throw new Error("Not visible");
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    if (key) await page.keyboard.down(key);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
    if (key) await page.keyboard.up(key);
  };
  const before = await drawn();
  await button(page, "Edit").click();
  await topbar.getByRole("button", { name: "Ground floor" }).click();
  // Whatever has been used last, a letter chooses a tool, and space moves the plan.
  await areas(page).getByRole("toolbar").getByRole("button", { name: "Wall" }).click();
  const hall = plan.getByText("Hall");
  const was = await hall.boundingBox();
  await pull(hall, 60, 20, "Space");
  expect((await hall.boundingBox())?.x).toBeCloseTo((was?.x ?? 0) + 60, 0);
  await page.keyboard.press("v");
  await expect(
    areas(page).getByRole("toolbar").getByRole("button", { name: "Select" }),
  ).toHaveAttribute("aria-pressed", "true");

  const opening = plan.locator('[data-hit="opening"] .hit-fill').first();
  await opening.click();
  const width = plan.locator(".grips-layer .dim-text");
  const wide = await width.textContent();
  await pull(plan.locator('[data-grip="opening-end"][data-extra="end"] .grip-dot'), -21, 4);
  await expect(width).not.toHaveText(wide ?? "");

  // An outer wall, which others divide into pieces.
  await pull(plan.locator('[data-hit="wall"]').first(), 9, -33);

  await topbar.getByRole("button", { name: "Upstairs" }).click();
  const balcony = plan.locator(".ground-balcony");
  await balcony.click();
  await pull(plan.locator('[data-grip="poly-vertex"][data-extra="2"] .grip-dot'), -40, 45);
  await areas(page).getByRole("combobox", { name: "Railing" }).selectOption("glass");

  await topbar.getByRole("button", { name: "Outdoors" }).click();
  await areas(page).getByRole("slider", { name: "North" }).focus();
  await page.keyboard.press("ArrowRight");

  await topbar.getByRole("button", { name: "Roof" }).first().click();
  const roof = areas(page).locator("rp-editor-roof");
  await expect(roof.locator("rp-house-3d canvas")).toBeVisible();
  await page.waitForTimeout(600);
  await roof.getByRole("button", { name: "Red" }).click();
  await roof.getByRole("spinbutton", { name: /Overhang/ }).fill("0.8");
  await roof.getByRole("button", { name: "Solar panels" }).click();
  const picture = await roof.locator("rp-house-3d").boundingBox();
  if (!picture) throw new Error("Not visible");
  await page.mouse.click(picture.x + picture.width * 0.48, picture.y + picture.height * 0.4);
  await roof.getByRole("spinbutton", { name: "Rows" }).fill("1");
  await page.keyboard.press("Tab");
  await page.screenshot({ path: testInfo.outputPath("panels.png") });
  await button(page, "Save").click();
  await expect(button(page, "Save")).toHaveCount(0);

  const after = await drawn();
  expect(after.north).toBe(before.north + 5);
  expect(after.buildings[0]?.roof).toMatchObject({
    color: "red",
    overhang: 0.8,
    parts: [{ kind: "solar", columns: 4, rows: 1 }],
  });
  const straight = after.plans.flatMap(({ walls }) => walls);
  expect(straight.every(({ begin: a, end: b }) => a.x === b.x || a.y === b.y)).toBe(true);
  const edited = after.plans.flatMap(({ rooms }) => rooms).find(({ kind }) => kind === "balcony");
  expect(edited?.railing).toBe("glass");
  const outline = edited?.outline ?? [];
  expect(new Set(outline.map(({ x }) => x)).size).toBe(2);
  expect(new Set(outline.map(({ y }) => y)).size).toBe(2);
  expect(outline).not.toEqual(
    before.plans.flatMap(({ rooms }) => rooms).find(({ kind }) => kind === "balcony")?.outline,
  );
});

test("follows a light, and switches it on the plan", async ({ page }) => {
  await act(page, "light.turn_off", { entity_id: "light.ceiling" });
  const light = areas(page)
    .locator("rp-floorplan")
    .getByRole("button", { name: /Ceiling/ });
  await light.first().click();
  await expect.poll(async () => (await stateOf(page, "light.ceiling")).state).toBe("on");
});

test("heats as scheduled, respects a change by hand, and moves no shutter", async ({ page }) => {
  await store(page, { schedules: EMPTY_SCHEDULE });
  const covers = await stateOf(page, "cover.window");
  await act(page, "climate.set_preset_mode", {
    entity_id: "climate.heating",
    preset_mode: "away",
  });
  await button(page, "Schedules").click();
  await areas(page).getByText("Normal", { exact: true }).click();
  await button(page, /^Start with 06:30/).click();
  await button(page, "Shutters").click();
  await button(page, "Start with sunrise and sunset").click();
  await button(page, "Save").click();
  await expect(button(page, "Save")).toHaveCount(0);

  const now = new Date();
  const minute = now.getHours() * 60 + now.getMinutes();
  const scheduled = minute >= 390 && minute < 1320 ? "comfort" : "eco";
  const preset = async (): Promise<string | undefined> =>
    (await stateOf(page, "climate.heating")).preset;
  await expect.poll(preset).toBe(scheduled);
  expect(await stateOf(page, "cover.window")).toEqual(covers);

  await act(page, "climate.set_preset_mode", { entity_id: "climate.heating", preset_mode: "away" });
  await button(page, "Heating").click();
  await areas(page).getByText("What happens").click();
  await expect(areas(page).getByText(/Changed by hand/)).toBeVisible();
  expect(await preset()).toBe("away");
  await button(page, "Back to schedule").click();
  await expect.poll(preset).toBe(scheduled);
});

test("moves a block of a schedule, and opens it from the result", async ({ page }) => {
  const times = [
    [0, 390, "eco"],
    [390, 1320, "comfort"],
    [1320, 1440, "eco"],
  ] as const;
  const parts = times.map(([begin, end, value]) => ({
    begin: { at: begin },
    end: { at: end },
    value,
  }));
  const week = [{ days: [0, 1, 2, 3, 4, 5, 6], parts }];
  const rows = { heating: [{ target: null, except_areas: [], week }] };
  await store(page, { schedules: [{ ...EMPTY_SCHEDULE[0], rows }] });
  await button(page, "Schedules").click();
  const bar = areas(page).locator("rp-schedule-bar").first();
  await bar.getByRole("button", { name: /Comfort/ }).click();
  await expect(areas(page).locator("rp-schedule-part-card")).toContainText("06:30 to 22:00");

  const block = bar.getByRole("button", { name: /Comfort/ });
  await expect(block).toHaveAttribute("aria-label", /06:30–22:00/);
  const box = await block.boundingBox();
  if (!box) throw new Error("Not visible");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Its width is 930 minutes.
  await page.mouse.move(x + (box.width * 60) / 930, y, { steps: 10 });
  await page.mouse.up();
  await expect(block).toHaveAttribute("aria-label", /07:30–23:00/);
  await expect(bar.getByRole("button", { name: /Eco/ })).toHaveCount(2);
  await button(page, "Undo").click();
  await expect(block).toHaveAttribute("aria-label", /06:30–22:00/);
});

test("schedule block tap selects without saving, release outside disarms, and remote change cancels pending press", async ({
  page,
}) => {
  const makeRows = (middle: string) => ({
    heating: [
      {
        target: null,
        except_areas: [],
        week: [
          {
            days: [0, 1, 2, 3, 4, 5, 6],
            parts: [
              { begin: { at: 0 }, end: { at: 390 }, value: "eco" },
              { begin: { at: 390 }, end: { at: 1320 }, value: middle },
              { begin: { at: 1320 }, end: { at: 1440 }, value: "eco" },
            ],
          },
        ],
      },
    ],
  });
  await store(page, { schedules: [{ ...EMPTY_SCHEDULE[0], rows: makeRows("comfort") }] });
  await button(page, "Schedules").click();
  await areas(page)
    .getByRole("button", { name: /^Normal\b/ })
    .click();

  const bar = areas(page).locator("rp-schedule-bar").first();
  const block = bar.getByRole("button", { name: /Comfort/ });
  await expect(block).toHaveAttribute("aria-label", /06:30–22:00/);

  // A tap selects the part and leaves no unsaved changes.
  await block.click();
  await expect(areas(page).locator("rp-schedule-part-card")).toContainText("06:30 to 22:00");
  await expect(button(page, "Save")).toHaveCount(0);

  // Pressing, moving vertically off the track, releasing, then moving back over the track must not arm a drag.
  const box = await block.boundingBox();
  if (!box) throw new Error("Not visible");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 80, { steps: 4 });
  await page.mouse.up();
  await page.mouse.move(x, y);
  await page.mouse.move(x + 40, y, { steps: 4 });
  await expect(block).toHaveAttribute("aria-label", /06:30–22:00/);
  await expect(button(page, "Save")).toHaveCount(0);

  // Holding while another session changes Comfort -> Away cancels the pending press.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await store(page, { schedules: [{ ...EMPTY_SCHEDULE[0], rows: makeRows("away") }] });
  const awayBlock = bar.getByRole("button", { name: /Away/ });
  await expect(awayBlock).toBeVisible();
  await page.mouse.move(x + 40, y, { steps: 6 });
  await page.mouse.up();
  await expect(awayBlock).toHaveAttribute("aria-label", /06:30–22:00/);
  await expect(button(page, "Save")).toHaveCount(0);
});

test("navigating within Home Assistant keeps unsaved Better Areas work and undo history", async ({
  page,
}) => {
  await store(page, { schedules: EMPTY_SCHEDULE });
  await button(page, "Schedules").click();
  await button(page, "Add override").click();
  await expect(button(page, "Save")).toBeVisible();
  await expect(areas(page).getByText("New override").first()).toBeVisible();

  // Navigate to Room Panels via Home Assistant's router and return with Back.
  await page.evaluate(() => {
    history.pushState(null, "", "/room-panels");
    window.dispatchEvent(new Event("location-changed"));
  });
  await expect(page.locator("room-panels-editor")).toBeVisible({ timeout: 15_000 });
  await page.goBack();
  await expect(areas(page)).toBeVisible({ timeout: 15_000 });
  await expect(button(page, "Save")).toBeVisible();
  await button(page, "Undo").click();
  await expect(button(page, "Save")).toHaveCount(0);
});

test("focused text field survives an incoming save and preview reflects draft edits and trial mode", async ({
  page,
}) => {
  const overrideLayer = {
    id: "winter_ov",
    name: "Winter",
    color: "#6fb6dc",
    is_enabled: true,
    condition: { kind: "season", options: { from: "01-01", to: "12-31" } },
    rows: {
      heating: [
        {
          target: null,
          except_areas: [],
          week: [
            {
              days: [0, 1, 2, 3, 4, 5, 6],
              parts: [{ begin: { at: 720 }, end: { at: 780 }, value: "comfort" }],
            },
          ],
        },
      ],
    },
  };
  const normalLayer = {
    ...EMPTY_SCHEDULE[0],
    rows: {
      heating: [
        {
          target: null,
          except_areas: [],
          week: [
            {
              days: [0, 1, 2, 3, 4, 5, 6],
              parts: [{ begin: { at: 0 }, end: { at: 1440 }, value: "eco" }],
            },
          ],
        },
      ],
    },
  };
  await store(page, { schedules: [overrideLayer, normalLayer] });
  await button(page, "Schedules").click();
  await areas(page).getByText("Winter", { exact: true }).click();

  // Typing in focused layer name input must survive an incoming save from another session.
  const nameInput = areas(page).locator("rp-schedule-layer-card").getByRole("textbox", {
    name: "Name",
  });
  await nameInput.click();
  await nameInput.fill("My unsaved text");
  await store(page, {
    schedules: [{ ...overrideLayer, name: "Changed in other tab" }, normalLayer],
  });
  await expect(areas(page).getByText("Someone else changed")).toBeVisible();
  await expect(nameInput).toHaveValue("My unsaved text");

  // Switching to "What happens" with the unsaved renamed override still shows its 12:00–13:00 Comfort interval.
  await areas(page).getByText("What happens").click();
  await expect(
    areas(page)
      .locator("rp-schedule-bar")
      .first()
      .getByRole("button", { name: /12:00–13:00 Comfort/ }),
  ).toBeVisible();

  // Entering trial mode hides live "End" and returning to now restores the live view.
  await act(page, "climate.set_preset_mode", {
    entity_id: "climate.heating",
    preset_mode: "away",
  });
  await expect(button(page, "Back to schedule")).toBeVisible();
  await areas(page).getByRole("button", { name: "Preview My unsaved text", exact: true }).click();
  await expect(areas(page).getByText(/Trial preview/)).toBeVisible();
  await expect(button(page, "Back to schedule")).toHaveCount(0);
  await button(page, "Back to now").click();
  await expect(areas(page).getByText(/Trial preview/)).toHaveCount(0);
  await expect(button(page, "Back to schedule")).toBeVisible();
  await button(page, "Discard").click();
});

test("shapes the ground, and shows it with a sky and the sun of another time", async ({ page }) => {
  await open(page);
  await button(page, "Outdoors").first().click();
  await button(page, "Edit").click();
  await areas(page).locator('[data-tool="outdoors"]').click();
  await areas(page).getByRole("button", { name: "Height", exact: true }).click();
  const canvas = areas(page).locator("rp-plan-canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("No canvas");
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.85);
  const height = areas(page).getByLabel("Height (m)");
  await height.fill("-1.5");
  await height.press("Enter");
  await expect(canvas.locator(".ground-point")).toContainText("−1.50");
  await expect(canvas.locator(".contour").first()).toBeAttached();
  await button(page, "Save").click();
  await expect(areas(page).getByText("Unsaved changes")).toHaveCount(0);
  const plans = (await snapshot(page)).house["plans"] as { ground?: { height: number }[] }[];
  expect(plans.flatMap(({ ground = [] }) => ground.map((point) => point.height))).toEqual([-1.5]);

  await button(page, "Done").click();
  await button(page, "3D").first().click();
  const view = areas(page).locator("rp-areas-3d");
  await expect(view.locator("rp-house-3d canvas")).toBeVisible();
  for (const backdrop of ["Studio", "Plain", "Sky"]) {
    await view.getByRole("button", { name: backdrop, exact: true }).click();
    await expect(view.getByRole("button", { name: backdrop, exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  }
  await view.getByRole("slider").fill("720");
  await expect(view.locator(".clock")).toHaveText("12:00");

  // While time goes on, the picture has to go on as well, not only once it stops.
  await view.locator('input[type="date"]').fill("2026-06-21");
  const picture = view.locator("rp-house-3d");
  const noon = await picture.screenshot();
  await view.getByRole("button", { name: "Let the sun move" }).click();
  await expect(view.locator(".clock")).toHaveText(/^1[4-9]:/);
  expect((await picture.screenshot()).equals(noon)).toBe(false);
  await view.getByRole("button", { name: "Stop" }).click();
  const path = view.getByRole("button", { name: "Sun path" });
  await expect(path).toHaveAttribute("aria-pressed", "true");
  const withPath = await picture.screenshot();
  await path.click();
  await expect(path).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => (await picture.screenshot()).equals(withPath)).toBe(false);
  await view.getByRole("button", { name: "Now" }).click();
  await expect(view.getByRole("button", { name: "Now" })).toHaveAttribute("aria-pressed", "true");
});

test("places stairs freely, cuts an opening above them, and a chimney goes through all floors", async ({
  page,
}, testInfo) => {
  await open(page);
  await button(page, "Edit").click();
  const canvas = areas(page).locator("rp-plan-canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Not visible");
  const structure = async (name: string) => {
    await areas(page).locator('[data-tool="structure"]').click();
    await areas(page).getByRole("button", { name, exact: true }).click();
  };
  await areas(page).locator('[data-tool="structure"]').click();
  await page.screenshot({ path: testInfo.outputPath("tool.png") });
  await areas(page).getByRole("button", { name: "Half turn", exact: true }).click();
  await page.mouse.click(box.x + box.width * 0.42, box.y + box.height * 0.45);
  await expect(areas(page).getByLabel("Shape")).toHaveValue("half_stairs");
  await areas(page).getByRole("switch", { name: "Mirrored" }).click();
  await page.keyboard.press("r");
  const cut = areas(page).getByRole("button", { name: /^Cut an opening into/ });
  await cut.click();
  await expect(cut).toHaveCount(0);

  await structure("Chimney");
  await page.mouse.click(box.x + box.width * 0.62, box.y + box.height * 0.5);
  const width = areas(page).getByLabel("Width (m)");
  await width.fill("0.4");
  await width.press("Enter");
  await page.screenshot({ path: testInfo.outputPath("ground.png") });
  await button(page, "Upstairs").click();
  await expect(canvas.locator('[data-hit="chimney"]')).toHaveCount(1);
  await expect(canvas.locator(".floor-hole")).toHaveCount(1);

  // An opening can be drawn as well.
  await structure("Floor opening");
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.7, { steps: 4 });
  await page.mouse.up();
  await expect(canvas.locator(".floor-hole")).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath("upstairs.png") });
  await button(page, "Save").click();
  await expect(areas(page).getByText("Unsaved changes")).toHaveCount(0);

  const house = (await snapshot(page)).house as {
    plans: {
      rooms: { kind: string }[];
      objects: { kind: string; angle: number; is_mirrored?: boolean }[];
    }[];
    buildings: { roof?: { parts?: { kind: string; width?: number }[] } }[];
  };
  const stairs = house.plans.flatMap(({ objects }) =>
    objects.filter(({ kind }) => kind === "half_stairs"),
  );
  expect(stairs).toEqual([expect.objectContaining({ angle: 90, is_mirrored: true })]);
  const holes = house.plans.map(({ rooms }) => rooms.filter(({ kind }) => kind === "hole").length);
  expect(holes.filter(Boolean)).toEqual([2]);
  const chimneys = house.buildings.flatMap(({ roof }) =>
    (roof?.parts ?? []).filter(({ kind }) => kind === "chimney"),
  );
  expect(chimneys).toEqual([expect.objectContaining({ width: 0.4 })]);
  await button(page, "Done").click();
  await button(page, "3D").first().click();
  await expect(areas(page).locator("rp-house-3d canvas")).toBeVisible();
});

test("the plan shows the icon that an entity has in Home Assistant", async ({ page }, testInfo) => {
  await open(page);
  const iconOf = (entity: string) =>
    areas(page)
      .locator(`rp-floorplan [data-entity="${entity}"] rp-icon`)
      .evaluate((icon) => (icon as unknown as { path: string }).path);
  const [lamp] = await page.evaluate(async () => {
    const { hass } = document.querySelector("home-assistant") as never as {
      hass: { connection: { sendMessagePromise(message: object): Promise<object> } };
    };
    const message = { type: "room_panels/icons", icons: ["mdi:lamp"] };
    return Object.values(await hass.connection.sendMessagePromise(message)) as string[];
  });
  await expect.poll(() => iconOf("switch.wall_lamp")).toBe(lamp);
  expect(await iconOf("light.ceiling")).not.toBe(lamp);
  await page.screenshot({ path: testInfo.outputPath("icons.png") });
});

test("furniture on a rug can still be taken", async ({ page }) => {
  await open(page);
  await button(page, "Edit").click();
  const canvas = areas(page).locator("rp-plan-canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Not visible");
  const [x, y] = [box.x + box.width * 0.42, box.y + box.height * 0.45];
  for (const name of ["Table", "Rug"]) {
    await areas(page).locator('[data-tool="furniture"]').click();
    await areas(page).getByRole("button", { name, exact: true }).click();
    await page.mouse.click(x, y);
  }
  const inspector = areas(page).locator("rp-editor-inspector");
  await expect(inspector).toContainText("Rug");
  await page.keyboard.press("Escape");
  await page.mouse.click(x, y);
  await expect(inspector).toContainText("Table");
});

test("shows each room with its status, its schedules and where it is", async ({
  page,
}, testInfo) => {
  await open(page);
  await button(page, "Rooms").click();
  const rooms = areas(page).locator("rp-areas-rooms");
  await expect(rooms.locator("h2")).toContainText(["Ground floor", "Upstairs"]);
  const card = rooms.locator('[data-area="living_room"]');
  await expect(card).toContainText("20.3 °C");
  await expect(card).toContainText("on");
  await page.screenshot({ path: testInfo.outputPath("rooms.png"), fullPage: true });

  await card.click();
  const heating = rooms.locator('rp-room-schedule[data-kind="heating"]');
  await expect(heating).toContainText("Presets");
  await expect(rooms.locator("rp-floorplan")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("room.png"), fullPage: true });

  // Its own week can be changed right here.
  const normal = heating.locator('section[data-layer="normal"]');
  await normal.locator("rp-schedule-bar button.st").nth(1).click();
  await expect(heating.locator("rp-schedule-part-card")).toBeVisible();
  await rooms.locator('[data-dimension="3d"]').first().click();
  await expect(rooms.locator("rp-house-3d canvas")).toBeVisible();
  await page.waitForTimeout(700);
  await page.screenshot({ path: testInfo.outputPath("room-3d.png"), fullPage: true });

  // Times that a room shares are only shown until it gets its own.
  const shutters = rooms.locator('rp-room-schedule[data-kind="shutters"]');
  await expect(shutters).toContainText("As in “Living and dining”");
  await shutters.getByRole("button", { name: "Set own times" }).first().click();
  await expect(areas(page).getByText("Unsaved changes")).toBeVisible();
  await expect(
    shutters.locator('section[data-layer="normal"] rp-schedule-row-group'),
  ).toBeVisible();
  await button(page, "Discard").click();

  await rooms.getByRole("button", { name: "Show in 3D" }).click();
  await expect(areas(page).locator("rp-areas-detail")).toContainText("Living Room");
  await page.waitForTimeout(700);
  await page.screenshot({ path: testInfo.outputPath("plan-3d.png") });
  await button(page, "2D").first().click();
  await areas(page).getByRole("button", { name: "Room and schedules" }).click();
  await expect(heating).toBeVisible();
  await rooms.getByRole("button", { name: "All rooms" }).click();
  await expect(card).toBeVisible();
});

test("places a display on the wall, and opens what it shows", async ({ page }, testInfo) => {
  await open(page);
  await button(page, "Edit").click();
  const canvas = areas(page).locator("rp-plan-canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Not visible");
  await areas(page).locator('[data-tool="device"]').click();
  await areas(page).getByRole("button", { name: "Panel", exact: true }).click();
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.35);
  await areas(page).getByLabel("What does it show?").selectOption("Hallway");
  await areas(page)
    .getByLabel("Which display is it?")
    .selectOption({ label: "Hall · Hallway display" });
  await expect(canvas.locator(".item-circle.selected")).not.toHaveClass(/unbound/);
  await page.screenshot({ path: testInfo.outputPath("panel.png") });
  await button(page, "Save").click();
  await expect(areas(page).getByText("Unsaved changes")).toHaveCount(0);
  await button(page, "Done").click();
  await areas(page).locator("rp-floorplan").getByRole("button", { name: "Hallway" }).click();
  const link = areas(page).getByRole("link", { name: "Open panel" });
  await expect(link).toHaveAttribute("href", "/wall/hallway");
  await expect(areas(page).getByRole("button", { name: "Turn on screen" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("opened.png") });
});

test("turns the grid so that a house lies straight on it", async ({ page }, testInfo) => {
  await open(page);
  const { house } = await snapshot(page);
  const [first, ...others] = house["buildings"] as { id: string }[];
  const pivot = { x: 5, y: 4 };
  await store(page, { buildings: [{ ...first, angle: 336, pivot }, ...others], north: 0 });
  await button(page, "Outdoors").first().click();
  await button(page, "Edit").click();
  await page.screenshot({ path: testInfo.outputPath("before.png") });
  await areas(page)
    .getByRole("button", { name: /^Align the grid with/ })
    .first()
    .click();
  await expect(areas(page).getByLabel("Direction of the grid (°)")).toHaveValue("-24");
  await page.screenshot({ path: testInfo.outputPath("after.png") });
  // Saying that it is saved must not move anything.
  const editor = areas(page).locator("rp-plan-editor");
  const before = await editor.boundingBox();
  await button(page, "Save").click();
  await expect(areas(page).getByRole("status")).toHaveText("Saved.");
  await page.screenshot({ path: testInfo.outputPath("saved.png") });
  expect(await editor.boundingBox()).toEqual(before);
  await expect(areas(page).getByText("Unsaved changes")).toHaveCount(0);
  const saved = (await snapshot(page)).house as { north: number; buildings: { angle?: number }[] };
  expect(saved.north).toBe(24);
  expect(saved.buildings[0]?.angle).toBeUndefined();

  // By hand, the same way back.
  const direction = areas(page).getByLabel("Direction of the grid (°)");
  await direction.fill("0");
  await direction.press("Enter");
  await button(page, "Save").click();
  await expect(areas(page).getByText("Unsaved changes")).toHaveCount(0);
  const back = (await snapshot(page)).house as { north: number; buildings: { angle?: number }[] };
  expect([back.north, back.buildings[0]?.angle]).toEqual([0, 336]);
  // What is no number leaves everything as it is.
  await direction.fill("");
  await direction.press("Enter");
  await expect(direction).toHaveValue("0");
  await expect(areas(page).getByText("Unsaved changes")).toHaveCount(0);
});

/** Two rooms of 5 by 4 metres, 100 to a metre, with a door between them. */
const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="700">
  <rect width="1200" height="700" fill="#fff"/>
  <path fill="#222" d="M100 100H1100V130H100ZM100 520H1100V550H100ZM100 100H130V550H100ZM1070 100H1100V550H1070ZM590 130H610V250H590ZM590 340H610V520H590Z"/>
  <path fill="none" stroke="#222" stroke-width="2" d="M610 250H700A90 90 0 0 1 610 340"/>
</svg>`;

test("turns a drawing into a floor", async ({ page }) => {
  await open(page);
  await button(page, "Ground floor").first().click();
  await button(page, "Edit").click();
  await button(page, "From a drawing").click();
  const dialog = areas(page).locator("rp-drawing-import");
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "plan.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(DRAWING),
  });
  const sheet = dialog.locator(".sheet");
  const box = await sheet.boundingBox();
  if (!box) throw new Error("No sheet");
  // Along the lower edge of the house, which is 10 metres long.
  for (const [end, x] of [
    ["from", 100],
    ["to", 1100],
  ] as const) {
    const handle = await dialog.locator(`[data-handle="${end}"]`).boundingBox();
    if (!handle) throw new Error("No handle");
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + (x / 1200) * box.width, box.y + (550 / 700) * box.height, {
      steps: 5,
    });
    await page.mouse.up();
  }
  await dialog.getByLabel("Length (m)").fill("10");
  await dialog.getByLabel("Length (m)").press("Tab");
  await dialog.getByRole("button", { name: "Find the walls" }).click();
  await expect(dialog.getByText("5 walls, 0 windows, 1 doors")).toBeVisible();
  await dialog.getByRole("button", { name: "Take over" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(areas(page).locator("rp-plan-canvas image")).toBeAttached();
  await button(page, "Save").click();
  await expect(areas(page).getByText("Unsaved changes")).toHaveCount(0);
  const plans = (await snapshot(page)).house["plans"] as {
    name: string;
    walls: unknown[];
    picture?: { image: string };
  }[];
  const floor = plans.find(({ name }) => name === "Ground floor");
  expect(floor?.walls).toHaveLength(5);
  const image = await page.request.get(`/api/image/serve/${floor?.picture?.image}/original`);
  expect(image.ok()).toBe(true);
});

test("activates a manual override on Schedules and shows it on the room page", async ({
  page,
}, testInfo) => {
  const { house } = await snapshot(page);
  const schedules = house["schedules"] as Record<string, unknown>[];
  const guests = schedules.find((l) => l["id"] === "guests");
  if (!guests) throw new Error("Expected Guests override in dev home");
  const isAfternoon = new Date().getHours() >= 12;
  const guestsPart = isAfternoon
    ? { begin: { at: 720 }, end: { at: 1440 }, value: "comfort" }
    : { begin: { at: 0 }, end: { at: 720 }, value: "comfort" };
  const updated = schedules.map((l) =>
    l["id"] === "guests"
      ? {
          ...l,
          presets: [{ target: null, temperatures: { comfort: 22.5 } }],
          rows: {
            heating: [
              {
                target: "living_room",
                except_areas: [],
                week: [{ days: [0, 1, 2, 3, 4, 5, 6], parts: [guestsPart] }],
              },
            ],
          },
        }
      : l,
  );
  // Add an active automatic override and an inactive one alongside Guests.
  const winter = {
    id: "winter",
    name: "Winter",
    color: "#6fb6dc",
    is_enabled: true,
    condition: { kind: "season", options: { from: "01-01", to: "12-31" } },
    rows: {
      heating: [
        {
          target: "living_room",
          except_areas: [],
          week: [
            {
              days: [0, 1, 2, 3, 4, 5, 6],
              parts: [{ begin: { at: 0 }, end: { at: 360 }, value: "comfort" }],
            },
          ],
        },
      ],
    },
  };
  const holiday = {
    id: "holiday",
    name: "Holiday",
    color: "#7fc49a",
    is_enabled: true,
    condition: { kind: "dates", options: { from: "2099-01-01T00:00", to: "2099-01-05T00:00" } },
    presets: [{ target: null, temperatures: { eco: 15 } }],
    rows: {},
  };
  await store(page, { schedules: [updated[0], winter, holiday, ...updated.slice(1)] });

  const findGuestsSwitch = () =>
    page.evaluate(() => {
      const { hass } = document.querySelector("home-assistant") as never as {
        hass: { states: Record<string, { state: string }> };
      };
      return Object.entries(hass.states).find(
        ([id]) => id.startsWith("switch.") && id.includes("guests"),
      );
    });

  await open(page);
  await button(page, "Schedules").click();
  const list = areas(page).locator("rp-schedule-layers-list");
  const guestsSwitch = list.getByRole("switch", { name: "Guests" });
  await expect(guestsSwitch).toBeVisible();
  await expect(guestsSwitch).toHaveAttribute("aria-checked", "false");
  // Automatic override shows a live badge, not a switch.
  const winterRow = list.locator('[data-layer="winter"]');
  await expect(winterRow.getByText("Applies now")).toBeVisible();
  await expect(winterRow.getByRole("switch")).toHaveCount(0);

  // Flip Guests on directly — no Save needed, and the HA switch entity follows.
  await guestsSwitch.click();
  await expect(guestsSwitch).toHaveAttribute("aria-checked", "true");
  await expect(areas(page).getByText("Unsaved changes")).toHaveCount(0);
  await expect.poll(async () => (await findGuestsSwitch())?.[1].state).toBe("on");

  // Capture light & dark, 1280 px & 390 px screenshots of Schedules.
  for (const [scheme, width, height] of [
    ["light", 1280, 900],
    ["dark", 1280, 900],
    ["light", 390, 844],
    ["dark", 390, 844],
  ] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    await page.screenshot({
      path: testInfo.outputPath(`schedules-${scheme}-${width}.png`),
      fullPage: true,
    });
  }

  // Open Rooms overview: Living Room status card marks Guests in its color.
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await button(page, "Rooms").click();
  const rooms = areas(page).locator("rp-areas-rooms");
  const livingCard = rooms.locator('[data-area="living_room"]');
  await expect(livingCard.locator(".ov-pill")).toContainText("Guests");
  await page.screenshot({ path: testInfo.outputPath("rooms-light-1280.png"), fullPage: true });

  // Open Living Room page: Today bar with legend, Guests open first with preset changes, quiet Holiday below Normal.
  await livingCard.click();
  const heating = rooms.locator('rp-room-schedule[data-kind="heating"]');
  await expect(heating.locator("[data-today] rp-schedule-bar")).toBeVisible();
  await expect(heating.locator("[data-today] .legend")).toContainText("Guests");
  await expect(heating.locator("[data-today] .legend")).toContainText("Normal");
  const sections = heating.locator("section");
  await expect(sections.first()).toHaveAttribute("data-layer", "guests");
  await expect(sections.first()).toHaveClass(/active-override/);
  await expect(sections.first()).toContainText("Applies now");
  await expect(sections.first()).toContainText("Comfort 22.5°");
  await expect(sections.last()).toHaveAttribute("data-layer", "holiday");
  await expect(sections.last()).toHaveClass(/quiet/);
  await expect(sections.last()).toContainText("Eco 15°");
  const presets = heating.locator("rp-room-presets");
  await expect(presets.locator("label.overridden")).toContainText("22.5°");
  await expect(presets.locator("label.overridden")).toContainText("Guests: 22.5°, usually");

  // Capture light & dark, 1280 px & 390 px screenshots of the Room page.
  for (const [scheme, width, height] of [
    ["light", 1280, 900],
    ["dark", 1280, 900],
    ["light", 390, 844],
    ["dark", 390, 844],
  ] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    await page.screenshot({
      path: testInfo.outputPath(`room-${scheme}-${width}.png`),
      fullPage: true,
    });
  }

  // Switch Guests off right from the room page.
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1280, height: 900 });
  const roomGuestsSwitch = heating
    .locator('section[data-layer="guests"]')
    .getByRole("switch", { name: "Guests" });
  await expect(roomGuestsSwitch).toHaveAttribute("aria-checked", "true");
  await roomGuestsSwitch.click();
  await expect(roomGuestsSwitch).toHaveAttribute("aria-checked", "false");
  await expect.poll(async () => (await findGuestsSwitch())?.[1].state).toBe("off");
});
