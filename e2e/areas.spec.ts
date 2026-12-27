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

test("draws a first plan from the areas of Home Assistant", async ({ page }) => {
  await store(page, { areas: {}, groups: [], openings: [], plans: [] });
  await button(page, "Start with my areas").click();
  const plan = areas(page).locator("rp-floorplan");
  await expect(plan).toBeVisible();
  await expect(plan.getByText("Living Room")).toBeVisible();
  // Nothing is stored before saving.
  expect((await snapshot(page)).house["plans"]).toEqual([]);
  await button(page, "Save").click();
  await expect(button(page, "Save")).toHaveCount(0);
  await open(page);
  await expect(plan.getByText("Living Room")).toBeVisible();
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
  await button(page, "End").click();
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
  await expect(areas(page).getByText(/^Your usual week/)).toBeVisible();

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
  await expect(button(page, "End")).toBeVisible();
  await areas(page).getByRole("switch", { name: "My unsaved text" }).click();
  await expect(areas(page).getByText(/Trial preview/)).toBeVisible();
  await expect(button(page, "End")).toHaveCount(0);
  await button(page, "Back to now").click();
  await expect(areas(page).getByText(/Trial preview/)).toHaveCount(0);
  await expect(button(page, "End")).toBeVisible();
  await button(page, "Discard").click();
});
