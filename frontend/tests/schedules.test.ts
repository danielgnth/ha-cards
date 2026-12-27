import { afterEach, describe, expect, test, vi } from "vitest";
import {
  type AreasHass,
  addOverrideLayer,
  barHandles,
  collectTargetPresets,
  estimateSunMinute,
  formatCondition,
  formatDayGroup,
  formatMinute,
  type HouseGateway,
  joinEqualDays,
  moveHandle,
  movePart,
  moveRange,
  moveScheduleLayer,
  paintBelowLayers,
  parseMinute,
  partitionDaysForRows,
  partsToSpans,
  type RoomPanelsAreas,
  removeScheduleLayer,
  resolveMomentMinute,
  setRangeValue,
  splitDayFromGroup,
  splitSpan,
  starterNormalRow,
  textsFor,
  toggleDayInGroup,
  toggleExceptArea,
  updatePartMoment,
} from "#areas";
import type {
  AreaGroup,
  AreaInfo,
  House,
  HouseSnapshot,
  ScheduleDay,
  ScheduleImport,
  ScheduleLayer,
  SchedulePart,
  ScheduleState,
} from "#domain";
import "#areas";

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Expected value");
  return value;
}

const AREAS: readonly AreaInfo[] = [
  {
    id: "living",
    name: "Living room",
    icon: "mdi:sofa",
    floor: "ground",
    temperature: "sensor.living_temp",
    humidity: null,
    occupancy: null,
  },
  {
    id: "office",
    name: "Office",
    icon: "mdi:desk",
    floor: "ground",
    temperature: "sensor.office_temp",
    humidity: null,
    occupancy: null,
  },
  {
    id: "guest",
    name: "Guest room",
    icon: "mdi:bed",
    floor: "up",
    temperature: null,
    humidity: null,
    occupancy: null,
  },
];

const GROUPS: readonly AreaGroup[] = [
  { id: "suite", name: "Guest suite", icon: "mdi:home", areas: ["guest"] },
];

function makeScheduleHouse(schedules?: readonly ScheduleLayer[]): House {
  const defaultSchedules: readonly ScheduleLayer[] = [
    {
      id: "guests",
      name: "Guests",
      color: "#b07fd0",
      is_enabled: true,
      condition: { kind: "dates", options: { from: "2026-12-27T15:00", to: "2026-12-30T11:00" } },
      rows: {
        heating: [
          {
            target: "office",
            except_areas: [],
            week: [
              {
                days: [0, 1, 2, 3, 4, 5, 6],
                parts: [{ begin: { at: 360 }, end: { at: 1320 }, value: "comfort" }],
              },
            ],
          },
        ],
      },
    },
    {
      id: "winter",
      name: "Winter",
      color: "#6fb6dc",
      is_enabled: true,
      condition: { kind: "season", options: { from: "11-01", to: "03-31" } },
      rows: {
        heating: [
          {
            target: null,
            except_areas: ["office"],
            week: [
              {
                days: [0, 1, 2, 3, 4, 5, 6],
                parts: [{ begin: { at: 330 }, end: { at: 390 }, value: "comfort" }],
              },
            ],
          },
        ],
      },
    },
    {
      id: "normal",
      name: "Normal",
      color: null,
      is_enabled: true,
      condition: null,
      rows: {
        heating: [
          {
            target: null,
            except_areas: [],
            week: [
              {
                days: [0, 1, 2, 3, 4],
                parts: [
                  { begin: { at: 0 }, end: { at: 390 }, value: "eco" },
                  { begin: { at: 390 }, end: { at: 1320 }, value: "comfort" },
                  { begin: { at: 1320 }, end: { at: 1440 }, value: "eco" },
                ],
              },
              {
                days: [5, 6],
                parts: [
                  { begin: { at: 0 }, end: { at: 480 }, value: "eco" },
                  { begin: { at: 480 }, end: { at: 1380 }, value: "comfort" },
                  { begin: { at: 1380 }, end: { at: 1440 }, value: "eco" },
                ],
              },
            ],
          },
        ],
      },
    },
  ];
  return {
    plugins: ["lights", "heating", "openings", "presence", "in_use", "schedules"],
    areas: {
      living: { heating: { climate: "climate.living" } },
      office: { heating: { climate: "climate.office" } },
      guest: { heating: { climate: "climate.guest" } },
    },
    groups: [...GROUPS],
    openings: [
      {
        id: "w1",
        kind: "window",
        area: "living",
        name: "Living window",
        shutter: "cover.living",
        place: { room: "r_living", side: "top", at: 4, width: 2 },
      },
    ],
    plans: [
      {
        id: "ground",
        name: "Ground floor",
        floor: "ground",
        rooms: [
          { id: "r_living", area: "living", x: 0, y: 0, width: 8, height: 6, is_outdoors: false },
        ],
        items: [],
      },
    ],
    schedules: schedules ?? defaultSchedules,
    alarm: null,
  };
}

function makeHass(): AreasHass {
  return {
    connection: {
      sendMessagePromise: vi.fn(async () => ({}) as never),
      subscribeMessage: vi.fn(async () => () => undefined),
    },
    locale: { language: "en" },
    states: {
      "climate.living": {
        state: "heat",
        attributes: {
          friendly_name: "Living thermostat",
          preset_modes: ["eco", "comfort", "boost"],
        },
      },
      "climate.office": {
        state: "heat",
        attributes: {
          friendly_name: "Office thermostat",
          preset_modes: ["eco", "comfort", "frost"],
        },
      },
      "climate.orphan": {
        state: "heat",
        attributes: { friendly_name: "Attic radiator", preset_modes: ["eco", "comfort"] },
      },
      "calendar.guests": {
        state: "off",
        attributes: { friendly_name: "Guests calendar" },
      },
      "cover.living": {
        state: "open",
        attributes: { friendly_name: "Living shutter", current_position: 100 },
      },
    },
  };
}

function makeScheduleState(): ScheduleState {
  return {
    day: "2026-12-25",
    layers: ["winter", "normal"],
    today: [
      {
        kind: "heating",
        area: "living",
        segments: [
          { begin: 0, end: 330, value: "eco", layer: "normal", row: null },
          { begin: 330, end: 390, value: "comfort", layer: "winter", row: null },
          { begin: 390, end: 1320, value: "comfort", layer: "normal", row: null },
          { begin: 1320, end: 1440, value: "eco", layer: "normal", row: null },
        ],
      },
    ],
    now: [
      {
        kind: "heating",
        area: "living",
        value: "comfort",
        reason: "schedule",
        layer: "normal",
        until: "2026-12-25T22:00:00",
      },
      {
        kind: "heating",
        area: "office",
        value: "22 °C",
        reason: "by_hand",
        layer: null,
        until: "2026-12-25T18:00:00",
      },
      {
        kind: "heating",
        area: "suite",
        value: "frost",
        reason: "not_in_use",
        layer: null,
        until: "2026-12-27T15:00:00",
      },
    ],
  };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("schedule-logic pure functions", () => {
  test("formats and parses minutes, resolves sun moments with offset and limits", () => {
    expect(formatMinute(0)).toBe("00:00");
    expect(formatMinute(390)).toBe("06:30");
    expect(formatMinute(1440)).toBe("24:00");
    expect(parseMinute("06:30")).toBe(390);
    expect(parseMinute("24:00")).toBe(1440);
    expect(parseMinute("25:00")).toBeNull();

    // Sunrise (~7:00) + 30 min = 7:30, clamped by not_before 8:00 -> 480.
    expect(estimateSunMinute({ at: 420, sun: "sunrise", offset: 30, not_before: 480 })).toBe(480);
    // Sunset (~18:00) clamped by not_after 16:15 -> 975.
    expect(estimateSunMinute({ at: 1080, sun: "sunset", not_after: 975 })).toBe(975);
    // resolveMomentMinute respects the stored display/fallback `at`.
    expect(resolveMomentMinute({ at: 390, sun: "sunrise" })).toBe(390);
  });

  test("groups, splits, joins, and formats weekdays", () => {
    const en = textsFor("en");
    const de = textsFor("de");
    expect(formatDayGroup([0, 1, 2, 3, 4], en)).toBe("Mon–Fri");
    expect(formatDayGroup([5, 6], en)).toBe("Sat, Sun");
    expect(formatDayGroup([0, 1, 2, 3, 4, 5, 6], en)).toBe("Every day");
    expect(formatDayGroup([0, 1, 2, 3, 4], de)).toBe("Mo–Fr");
    expect(formatDayGroup([5, 6], de)).toBe("Sa, So");

    const week = [
      { days: [0, 1, 2, 3, 4], parts: [{ begin: { at: 0 }, end: { at: 1440 }, value: "eco" }] },
      { days: [5, 6], parts: [{ begin: { at: 0 }, end: { at: 1440 }, value: "comfort" }] },
    ];
    // Split Friday off Mon–Fri.
    const split = splitDayFromGroup(week, 4);
    expect(split).toHaveLength(3);
    expect(split[0]?.days).toEqual([0, 1, 2, 3]);
    expect(split[1]?.days).toEqual([4]);
    expect(split[2]?.days).toEqual([5, 6]);

    // Joining equal days merges Mon–Thu and Fri back together.
    const joined = joinEqualDays(split);
    expect(joined).toHaveLength(2);
    expect(joined[0]?.days).toEqual([0, 1, 2, 3, 4]);

    // Toggle Saturday into Mon–Fri copies Mon–Fri to Sat and leaves Sun alone.
    const toggled = toggleDayInGroup(week, 0, 5);
    expect(toggled.week[0]?.days).toEqual([0, 1, 2, 3, 4, 5]);
    expect(toggled.week[1]?.days).toEqual([6]);

    // Partition across rows respects the finest split.
    const partitions = partitionDaysForRows([{ target: null, except_areas: [], week: split }]);
    expect(partitions).toEqual([[0, 1, 2, 3], [4], [5, 6]]);
  });

  test("moves handles in 5-min steps moving both adjacent parts, splits, sets As below, updates moments", () => {
    const parts: SchedulePart[] = [
      { begin: { at: 0 }, end: { at: 390 }, value: "eco" },
      { begin: { at: 390, sun: "sunrise" }, end: { at: 1320 }, value: "comfort" },
      { begin: { at: 1320 }, end: { at: 1440 }, value: "eco" },
    ];
    const spans = partsToSpans(parts);
    expect(spans).toHaveLength(3);
    const handles = barHandles(spans);
    expect(handles).toHaveLength(2);

    // Move handle 0 from 390 (6:30) to 418 -> snaps to 420 (7:00), moves BOTH part 0 end & part 1 begin.
    const moved = moveHandle(parts, must(handles[0]), 418);
    expect(moved[0]?.end).toEqual({ at: 420 });
    expect(moved[1]?.begin).toEqual({ at: 420 });

    // Split the middle part.
    const split = splitSpan(moved, 420, 1320, true, "boost");
    expect(split.parts).toHaveLength(4);
    expect(split.parts[2]?.value).toBe("boost");

    // Set middle range to null ("As below").
    const cleared = setRangeValue(moved, 420, 1320, null);
    expect(cleared).toHaveLength(2);
    expect(partsToSpans(cleared)[1]?.kind).toBe("gap");

    // Update moment keeps flush neighbor aligned.
    const aligned = updatePartMoment(moved, 1, "begin", { at: 450 });
    expect(aligned[0]?.end.at).toBe(450);
    expect(aligned[1]?.begin.at).toBe(450);
  });

  test("moves a whole part, and its neighbors make room", () => {
    const part = (begin: SchedulePart["begin"], end: SchedulePart["end"]): SchedulePart => ({
      begin,
      end,
      value: "comfort",
    });
    const shown = (parts: readonly SchedulePart[]) => parts.map((p) => [p.begin.at, p.end.at]);
    const day = [
      part({ at: 0 }, { at: 390 }),
      part({ at: 390 }, { at: 1320 }),
      part({ at: 1320 }, { at: 1440 }),
    ];
    expect(shown(movePart(day, 1, 62))).toEqual([
      [0, 450],
      [450, 1380],
      [1380, 1440],
    ]);
    expect(shown(movePart(day, 1, 900))[1]).toEqual([505, 1435]);
    expect(shown(movePart(day, 1, -900))[1]).toEqual([5, 935]);
    // At the edge of the day, there is nothing that could fill the gap.
    expect(moveRange(day, 0)).toBeUndefined();
    expect(moveRange(day, 2)).toBeUndefined();

    const alone = [part({ at: 60 }, { at: 120 })];
    expect(shown(movePart(alone, 0, -500))).toEqual([[0, 60]]);
    expect(shown(movePart(alone, 0, 5000))).toEqual([[1380, 1440]]);

    const dusk = { at: 1000, sun: "sunset", offset: 10, not_after: 1200 } as const;
    const [moved] = movePart([part(dusk, { at: 1300 })], 0, 30);
    expect(moved?.begin).toEqual({ at: 1030, sun: "sunset", offset: 40, not_after: 1230 });
  });

  test("a part that grows over others leaves no overlap", () => {
    const part = (begin: number, end: number, value: string): SchedulePart => ({
      begin: { at: begin },
      end: { at: end },
      value,
    });
    const shown = (parts: readonly SchedulePart[]) =>
      parts.map((p) => [p.begin.at, p.end.at, p.value]);
    const day = [part(0, 390, "eco"), part(390, 1320, "comfort"), part(1320, 1440, "eco")];
    expect(shown(updatePartMoment(day, 0, "end", { at: 600 }))).toEqual([
      [0, 600, "eco"],
      [600, 1320, "comfort"],
      [1320, 1440, "eco"],
    ]);
    expect(shown(updatePartMoment(day, 0, "end", { at: 1380 }))).toEqual([
      [0, 1380, "eco"],
      [1380, 1440, "eco"],
    ]);
    const gap = [part(60, 120, "boost"), part(600, 660, "comfort")];
    expect(shown(updatePartMoment(gap, 0, "end", { at: 630 }))).toEqual([
      [60, 630, "boost"],
      [630, 660, "comfort"],
    ]);
    expect(shown(updatePartMoment(gap, 1, "begin", { at: 30 }))).toEqual([[30, 660, "comfort"]]);
  });

  test("paints dimmed lower layers, collects union of thermostat presets, and builds starter rows", () => {
    const house = makeScheduleHouse();
    const hass = makeHass();

    // Union of Living (eco, comfort, boost) + Office (eco, comfort, frost) + extra used "away".
    const presets = collectTargetPresets(house, null, hass, ["away"]);
    expect(presets).toEqual(["comfort", "eco", "frost", "boost", "away"]);

    // Painting layers below "guests" for living includes winter (330..390) over normal.
    const belowLiving = paintBelowLayers(house.schedules, "guests", "heating", "living", GROUPS, 0);
    expect(belowLiving).toEqual([
      { begin: 0, end: 330, value: "eco" },
      { begin: 330, end: 1320, value: "comfort" },
      { begin: 1320, end: 1440, value: "eco" },
    ]);
    // Office is in winter's except_areas, so winter does not paint over office.
    const belowOffice = paintBelowLayers(house.schedules, "guests", "heating", "office", GROUPS, 0);
    expect(belowOffice[0]?.end).toBe(390);
    // Normal has no layers below it.
    expect(paintBelowLayers(house.schedules, "normal", "heating", null, GROUPS, 0)).toEqual([]);

    // Starter rows.
    const heatStarter = starterNormalRow("heating", ["comfort", "eco"]);
    expect(heatStarter.week[0]?.parts.map((p) => [p.begin.at, p.end.at, p.value])).toEqual([
      [0, 390, "eco"],
      [390, 1320, "comfort"],
      [1320, 1440, "eco"],
    ]);
    const shutterStarter = starterNormalRow("shutters", []);
    expect(shutterStarter.week[0]?.parts[1]?.begin.sun).toBe("sunrise");
    expect(shutterStarter.week[0]?.parts[1]?.begin.not_before).toBe(420);
    expect(shutterStarter.week[0]?.parts[1]?.end.sun).toBe("sunset");
    const useStarter = starterNormalRow("in_use", []);
    expect(useStarter.week[0]?.parts[0]?.value).toBe("on");
  });

  test("manages layers without displacing Normal, toggles except_areas, and formats unknown conditions", () => {
    const house = makeScheduleHouse();
    const added = addOverrideLayer(house, "Holidays");
    expect(added.house.schedules[0]?.name).toBe("Holidays");
    expect(added.house.schedules[added.house.schedules.length - 1]?.condition).toBeNull();

    // Moving an override down cannot move past Normal.
    const moved = moveScheduleLayer(added.house, 0, 1);
    expect(moved.schedules[1]?.name).toBe("Holidays");
    expect(moveScheduleLayer(moved, 2, 3)).toBe(moved);

    // Removing Normal is refused; removing an override works.
    expect(removeScheduleLayer(moved, "normal").schedules).toHaveLength(moved.schedules.length);
    expect(removeScheduleLayer(moved, added.layer.id).schedules).toHaveLength(
      moved.schedules.length - 1,
    );

    // Toggling except_areas toggles membership cleanly.
    const toggled = toggleExceptArea(house, "winter", "heating", "living");
    expect(toggled.schedules[1]?.rows.heating?.[0]?.except_areas).toEqual(["office", "living"]);

    // Unknown condition kind formatted cleanly.
    const en = textsFor("en");
    expect(
      formatCondition(
        { kind: "sun_shines", options: { window: "w1" } },
        AREAS,
        GROUPS,
        undefined,
        en,
        "en",
      ),
    ).toContain("sun_shines");
  });

  test("partsToSpans lets later overlapping parts win while retaining original part indices", () => {
    const parts: SchedulePart[] = [
      { begin: { at: 0 }, end: { at: 1440 }, value: "eco" },
      { begin: { at: 360 }, end: { at: 600 }, value: "comfort" },
    ];
    const spans = partsToSpans(parts);
    expect(
      spans.map((s) => ({
        begin: s.begin,
        end: s.end,
        value: s.part?.value,
        partIndex: s.partIndex,
      })),
    ).toEqual([
      { begin: 0, end: 360, value: "eco", partIndex: 0 },
      { begin: 360, end: 600, value: "comfort", partIndex: 1 },
      { begin: 600, end: 1440, value: "eco", partIndex: 0 },
    ]);
  });

  test("preserves sunset next to a fixed time across zero-delta moves, value changes, and unrelated edits", () => {
    const sunset: SchedulePart["end"] = { at: 1080, sun: "sunset" };
    const parts: SchedulePart[] = [
      { begin: { at: 0 }, end: sunset, value: "eco" },
      { begin: { at: 1080 }, end: { at: 1320 }, value: "comfort" },
      { begin: { at: 1320 }, end: { at: 1440 }, value: "eco" },
    ];
    // Zero-delta move keeps sunset intact.
    const zeroMoved = movePart(parts, 1, 0);
    expect(zeroMoved[0]?.end).toEqual(sunset);

    // Changing part 1's value to match part 0 keeps both parts so the seasonal gap survives.
    const sameVal = setRangeValue(parts, 1080, 1320, "eco");
    expect(sameVal[0]?.end).toEqual(sunset);
    expect(sameVal[1]?.begin).toEqual({ at: 1080 });
    expect(sameVal[1]?.end).toEqual({ at: 1440 });

    // Moving part 1's end does not overwrite part 0's sunset.
    const endEdited = updatePartMoment(parts, 1, "end", { at: 1260 });
    expect(endEdited[0]?.end).toEqual(sunset);
  });
});

describe("room-panels-areas schedules page", () => {
  function setup(options?: {
    house?: House;
    importResult?: ScheduleImport | { readonly errorCode: string };
    scheduleError?: string;
    hints?: HouseSnapshot["hints"];
  }) {
    let pushHouse: ((s: HouseSnapshot) => void) | undefined;
    let pushSched: ((s: ScheduleState) => void) | undefined;
    const previewResult: readonly ScheduleDay[] = [
      {
        kind: "heating",
        area: "living",
        segments: [{ begin: 0, end: 1440, value: "boost", layer: "guests", row: null }],
      },
    ];
    const gateway: HouseGateway = {
      subscribe: vi.fn(async (cb) => {
        pushHouse = cb;
        return () => undefined;
      }),
      save: vi.fn(async (_h, rev) => ({ revision: rev + 1 })),
      suggest: vi.fn(async () => ({})),
      draft: vi.fn(async () => makeScheduleHouse()),
      updateArea: vi.fn(async () => undefined),
      setEntityArea: vi.fn(async () => undefined),
      toggleLight: vi.fn(async () => undefined),
      setCoverPosition: vi.fn(async () => undefined),
      subscribeSchedules: vi.fn(async (cb) => {
        if (options?.scheduleError) throw { code: options.scheduleError };
        pushSched = cb;
        return () => undefined;
      }),
      previewSchedules: vi.fn(async () => previewResult),
      resumeSchedule: vi.fn(async () => undefined),
      importSchedules: vi.fn(async () => {
        if (!options?.importResult) throw { code: "not_found" };
        if ("errorCode" in options.importResult) throw { code: options.importResult.errorCode };
        return options.importResult;
      }),
    };

    const page = document.createElement("room-panels-areas") as RoomPanelsAreas;
    page.gateway = gateway;
    page.hass = makeHass();
    document.body.append(page);

    const house = options?.house ?? makeScheduleHouse();
    const snapshot: HouseSnapshot = {
      house,
      areas: AREAS,
      floors: [{ id: "ground", name: "Ground floor", level: 0 }],
      hints: options?.hints ?? [],
      has_occupancy: true,
      revision: 1,
    };

    return {
      page,
      gateway,
      pushHouse: (s: HouseSnapshot = snapshot) => must(pushHouse)(s),
      pushSched: (s: ScheduleState = makeScheduleState()) => pushSched?.(s),
    };
  }

  test("hides Schedules tab when schedules plugin is off and shows preset_missing hint", async () => {
    const houseNoSched: House = {
      ...makeScheduleHouse(),
      plugins: ["lights", "heating", "openings"],
    };
    const { page, pushHouse } = setup({
      house: houseNoSched,
      hints: [{ kind: "preset_missing", subject: "climate.living", area: "living" }],
    });
    await page.updateComplete;
    pushHouse();
    await page.updateComplete;

    const root = must(page.shadowRoot);
    expect(root.querySelector('[data-tab="schedules"]')).toBeNull();

    const overview = must(root.querySelector("rp-areas-overview"));
    await overview.updateComplete;
    expect(must(overview.shadowRoot).textContent).toContain(
      "This thermostat does not have the preset that its schedule wants",
    );
  });

  test("renders What happens, trial preview switches, and End button for manual holds", async () => {
    const { page, gateway, pushHouse, pushSched } = setup();
    await page.updateComplete;
    pushHouse();
    pushSched();
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;

    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    const schedRoot = must(sched.shadowRoot);

    // Now card shows "Right now, and why" and End button calls resumeSchedule.
    const nowCard = must(schedRoot.querySelector("rp-schedule-now-card"));
    await nowCard.updateComplete;
    expect(must(nowCard.shadowRoot).textContent).toContain("Living room: Comfort");
    expect(must(nowCard.shadowRoot).textContent).toContain("Changed by hand");
    must(must(nowCard.shadowRoot).querySelector<HTMLButtonElement>('[data-area="office"]')).click();
    expect(gateway.resumeSchedule).toHaveBeenCalledWith("heating", "office");

    // Flipping Guests switch in "What happens" enters trial preview without marking draft dirty.
    must(schedRoot.querySelector<HTMLButtonElement>('[data-trial-layer="guests"]')).click();
    await sched.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
    await sched.updateComplete;
    expect(gateway.previewSchedules).toHaveBeenCalled();
    expect(schedRoot.textContent).toContain("Trial preview");
    expect(root.textContent).not.toContain("Unsaved changes");

    // In trial mode, live End button is hidden and schedule-resume is blocked.
    await nowCard.updateComplete;
    expect(must(nowCard.shadowRoot).querySelector('[data-area="office"]')).toBeNull();
    (gateway.resumeSchedule as ReturnType<typeof vi.fn>).mockClear();
    nowCard.dispatchEvent(
      new CustomEvent("schedule-resume", { detail: { kind: "heating", area: "office" } }),
    );
    expect(gateway.resumeSchedule).not.toHaveBeenCalled();
  });

  test("adds override, edits condition, moves handle via keyboard, and confirms layer removal", async () => {
    const { page, pushHouse } = setup({ scheduleError: "unknown_command" });
    await page.updateComplete;
    pushHouse();
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;

    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    const schedRoot = must(sched.shadowRoot);

    // Select Normal layer and move a handle via keyboard ArrowRight (5 min step).
    must(schedRoot.querySelector<HTMLElement>('[data-layer="normal"]')).click();
    await sched.updateComplete;
    const bar = must(schedRoot.querySelector("rp-schedule-bar"));
    await bar.updateComplete;
    const handle = must(must(bar.shadowRoot).querySelector<HTMLElement>('[role="slider"]'));
    expect(handle.getAttribute("aria-valuetext")).toBe("06:30");
    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await page.updateComplete;
    await sched.updateComplete;
    await bar.updateComplete;
    const updatedHandle = must(must(bar.shadowRoot).querySelector<HTMLElement>('[role="slider"]'));
    expect(updatedHandle.getAttribute("aria-valuetext")).toBe("06:35");
    expect(root.textContent).toContain("Unsaved changes");

    // Add an override and edit its condition + remove with in-page confirmation.
    const addBtn = must(
      [...schedRoot.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
        b.textContent?.includes("Add override"),
      ),
    );
    addBtn.click();
    await page.updateComplete;
    await sched.updateComplete;

    const layerCard = must(schedRoot.querySelector("rp-schedule-layer-card"));
    await layerCard.updateComplete;
    const layerRoot = must(layerCard.shadowRoot);
    must(layerRoot.querySelector<HTMLButtonElement>('[data-cond-group="season"]')).click();
    await page.updateComplete;
    await sched.updateComplete;
    expect(schedRoot.textContent).toMatch(/1 Nov|Nov 1/);

    // Remove override requires in-page confirmation.
    const rmBtn = must(
      [...layerRoot.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
        b.textContent?.includes("Remove override"),
      ),
    );
    rmBtn.click();
    await layerCard.updateComplete;
    expect(layerRoot.querySelector('[role="alert"]')?.textContent).toContain("Remove override");
    must(layerRoot.querySelector<HTMLButtonElement>(".btn-danger")).click();
    await page.updateComplete;
    await sched.updateComplete;
    expect(schedRoot.textContent).not.toContain("New override");
  });

  test("offers starter schedules, shutters door-contact note, and Chauffage import with report", async () => {
    const emptyHouse = makeScheduleHouse([
      { id: "normal", name: "Normal", color: null, is_enabled: true, condition: null, rows: {} },
    ]);
    const importData: ScheduleImport = {
      schedules: makeScheduleHouse().schedules,
      areas: ["living", "office"],
      missing: ["climate.orphan"],
      has_rules: true,
    };
    const { page, pushHouse } = setup({ house: emptyHouse, importResult: importData });
    await page.updateComplete;
    pushHouse();
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;
    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
    await sched.updateComplete;
    const schedRoot = must(sched.shadowRoot);

    // Shutters tab shows door-contact and next-change sentence.
    must(schedRoot.querySelector<HTMLButtonElement>('[data-kind="shutters"]')).click();
    await sched.updateComplete;
    expect(schedRoot.textContent).toContain("door contact is open");
    expect(schedRoot.textContent).toContain("next change");

    // Back to heating -> Take over from Chauffage is offered and imports into unsaved draft with report.
    must(schedRoot.querySelector<HTMLButtonElement>('[data-kind="heating"]')).click();
    await sched.updateComplete;
    const importBtn = must(
      [...schedRoot.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
        b.textContent?.includes("Take over from Chauffage"),
      ),
    );
    importBtn.click();
    await page.updateComplete;
    await sched.updateComplete;

    expect(root.textContent).toContain("Unsaved changes");
    expect(schedRoot.textContent).toContain("Living room, Office");
    expect(schedRoot.textContent).toContain("Attic radiator");
    expect(schedRoot.textContent).toContain("Pause Chauffage");
    expect(schedRoot.textContent).toContain("rules");
  });

  test("tapping an already active condition group or moment mode does not reset settings", async () => {
    const house = makeScheduleHouse([
      {
        id: "guests",
        name: "Guests",
        color: "#b07fd0",
        is_enabled: true,
        condition: {
          kind: "dates",
          options: { from: "2027-01-03T10:00", to: "2027-01-30T18:00" },
        },
        rows: {
          heating: [
            {
              target: null,
              except_areas: [],
              week: [
                {
                  days: [0, 1, 2, 3, 4, 5, 6],
                  parts: [
                    {
                      begin: { at: 450, sun: "sunrise", offset: 30, not_before: 420 },
                      end: { at: 1080 },
                      value: "comfort",
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
      { id: "normal", name: "Normal", color: null, is_enabled: true, condition: null, rows: {} },
    ]);
    const { page, pushHouse } = setup({ house, scheduleError: "unknown_command" });
    await page.updateComplete;
    pushHouse();
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;
    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    const schedRoot = must(sched.shadowRoot);

    must(schedRoot.querySelector<HTMLElement>('[data-layer="guests"]')).click();
    await sched.updateComplete;

    // Tap already-active "Dates" condition chip.
    const layerCard = must(schedRoot.querySelector("rp-schedule-layer-card"));
    await layerCard.updateComplete;
    must(
      must(layerCard.shadowRoot).querySelector<HTMLButtonElement>('[data-cond-group="dates"]'),
    ).click();
    await page.updateComplete;
    await sched.updateComplete;
    expect(root.textContent).not.toContain("Unsaved changes");

    // Select the part and tap already-active "Sunrise" mode.
    const bar = must(schedRoot.querySelector("rp-schedule-bar"));
    await bar.updateComplete;
    must(must(bar.shadowRoot).querySelector<HTMLButtonElement>('[data-part="0"]')).click();
    await sched.updateComplete;
    const partCard = must(schedRoot.querySelector("rp-schedule-part-card"));
    await partCard.updateComplete;
    must(
      must(partCard.shadowRoot).querySelector<HTMLButtonElement>(
        '[data-edge="begin"][data-mode="sunrise"]',
      ),
    ).click();
    await page.updateComplete;
    await sched.updateComplete;
    expect(root.textContent).not.toContain("Unsaved changes");
  });

  test("editing an everyday row while viewing Sat, Sun splits only Sat, Sun and rejoins if equal", async () => {
    const house = makeScheduleHouse([
      {
        id: "normal",
        name: "Normal",
        color: null,
        is_enabled: true,
        condition: null,
        rows: {
          heating: [
            {
              target: null,
              except_areas: [],
              week: [
                {
                  days: [0, 1, 2, 3, 4],
                  parts: [
                    { begin: { at: 0 }, end: { at: 390 }, value: "eco" },
                    { begin: { at: 390 }, end: { at: 1320 }, value: "comfort" },
                    { begin: { at: 1320 }, end: { at: 1440 }, value: "eco" },
                  ],
                },
                {
                  days: [5, 6],
                  parts: [
                    { begin: { at: 0 }, end: { at: 480 }, value: "eco" },
                    { begin: { at: 480 }, end: { at: 1380 }, value: "comfort" },
                    { begin: { at: 1380 }, end: { at: 1440 }, value: "eco" },
                  ],
                },
              ],
            },
            {
              target: "living",
              except_areas: [],
              week: [
                {
                  days: [0, 1, 2, 3, 4, 5, 6],
                  parts: [
                    { begin: { at: 0 }, end: { at: 360 }, value: "eco" },
                    { begin: { at: 360 }, end: { at: 1320 }, value: "comfort" },
                    { begin: { at: 1320 }, end: { at: 1440 }, value: "eco" },
                  ],
                },
              ],
            },
          ],
        },
      },
    ]);
    const { page, gateway, pushHouse } = setup({ house, scheduleError: "unknown_command" });
    await page.updateComplete;
    pushHouse();
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;
    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    const schedRoot = must(sched.shadowRoot);

    must(schedRoot.querySelector<HTMLElement>('[data-layer="normal"]')).click();
    await sched.updateComplete;
    // Switch to Sat, Sun (day 5).
    must(schedRoot.querySelector<HTMLButtonElement>('[data-day="5"]')).click();
    await sched.updateComplete;

    // Move Living Room's first handle right by 5 min (360 -> 365).
    const bars = schedRoot.querySelectorAll("rp-schedule-bar");
    const livingBar = must(bars[1]);
    await livingBar.updateComplete;
    const handle = must(must(livingBar.shadowRoot).querySelector<HTMLElement>('[role="slider"]'));
    handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await page.updateComplete;
    await sched.updateComplete;

    // Save and inspect the saved house: Mon-Fri must still be 360, Sat-Sun 365.
    must(root.querySelector<HTMLButtonElement>(".header-actions .btn-primary")).click();
    await new Promise((r) => setTimeout(r, 0));
    const savedHouse = (gateway.save as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as House;
    const livingRow = savedHouse.schedules[0]?.rows.heating?.find((r) => r.target === "living");
    expect(livingRow?.week).toHaveLength(2);
    expect(livingRow?.week[0]?.days).toEqual([0, 1, 2, 3, 4]);
    expect(livingRow?.week[0]?.parts[1]?.begin.at).toBe(360);
    expect(livingRow?.week[1]?.days).toEqual([5, 6]);
    expect(livingRow?.week[1]?.parts[1]?.begin.at).toBe(365);
  });

  test("Change nothing here in an override excludes the area from All areas", async () => {
    const house = makeScheduleHouse([
      {
        id: "away_override",
        name: "Holiday",
        color: "#b07fd0",
        is_enabled: true,
        condition: { kind: "manual", options: {} },
        rows: {
          heating: [
            {
              target: null,
              except_areas: [],
              week: [
                {
                  days: [0, 1, 2, 3, 4, 5, 6],
                  parts: [{ begin: { at: 0 }, end: { at: 1440 }, value: "away" }],
                },
              ],
            },
            {
              target: "living",
              except_areas: [],
              week: [
                {
                  days: [0, 1, 2, 3, 4, 5, 6],
                  parts: [{ begin: { at: 0 }, end: { at: 1440 }, value: "comfort" }],
                },
              ],
            },
          ],
        },
      },
      { id: "normal", name: "Normal", color: null, is_enabled: true, condition: null, rows: {} },
    ]);
    const { page, gateway, pushHouse } = setup({ house, scheduleError: "unknown_command" });
    await page.updateComplete;
    pushHouse();
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;
    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    const schedRoot = must(sched.shadowRoot);

    must(schedRoot.querySelector<HTMLElement>('[data-layer="away_override"]')).click();
    await sched.updateComplete;
    const bars = schedRoot.querySelectorAll("rp-schedule-bar");
    const livingBar = must(bars[1]);
    await livingBar.updateComplete;
    must(must(livingBar.shadowRoot).querySelector<HTMLButtonElement>('[data-part="0"]')).click();
    await sched.updateComplete;

    const partCard = must(schedRoot.querySelector("rp-schedule-part-card"));
    await partCard.updateComplete;
    const removeBtn = must(
      must(partCard.shadowRoot).querySelector<HTMLButtonElement>(".actions .lnk.del"),
    );
    expect(removeBtn.textContent).toContain("Change nothing here");
    removeBtn.click();
    await page.updateComplete;

    must(root.querySelector<HTMLButtonElement>(".header-actions .btn-primary")).click();
    await new Promise((r) => setTimeout(r, 0));
    const savedHouse = (gateway.save as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as House;
    const overrideRows = savedHouse.schedules[0]?.rows.heating ?? [];
    expect(overrideRows.find((r) => r.target === "living")).toBeUndefined();
    expect(overrideRows.find((r) => r.target === null)?.except_areas).toContain("living");
  });

  test("schedule bar cancels a press when parts change before movement and disarms on release without capture leak", async () => {
    const house = makeScheduleHouse([
      {
        id: "normal",
        name: "Normal",
        color: null,
        is_enabled: true,
        condition: null,
        rows: {
          heating: [
            {
              target: null,
              except_areas: [],
              week: [
                {
                  days: [0, 1, 2, 3, 4, 5, 6],
                  parts: [
                    { begin: { at: 0 }, end: { at: 360 }, value: "eco" },
                    { begin: { at: 360 }, end: { at: 1320 }, value: "comfort" },
                    { begin: { at: 1320 }, end: { at: 1440 }, value: "eco" },
                  ],
                },
              ],
            },
          ],
        },
      },
    ]);
    const { page, pushHouse } = setup({ house, scheduleError: "unknown_command" });
    await page.updateComplete;
    pushHouse();
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;
    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    const schedRoot = must(sched.shadowRoot);
    must(schedRoot.querySelector<HTMLElement>('[data-layer="normal"]')).click();
    await sched.updateComplete;

    const bar = must(schedRoot.querySelector("rp-schedule-bar"));
    await bar.updateComplete;
    const barRoot = must(bar.shadowRoot);
    const trackWrap = must(barRoot.querySelector<HTMLElement>(".track-wrap"));
    const captureSpy = vi.fn();
    trackWrap.setPointerCapture = captureSpy;
    trackWrap.releasePointerCapture = vi.fn();
    trackWrap.hasPointerCapture = vi.fn(() => true);
    const block = must(barRoot.querySelector<HTMLButtonElement>('[data-part="1"]'));

    // Pointer-down captures immediately on trackWrap.
    block.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 1,
        button: 0,
        buttons: 1,
        isPrimary: true,
        clientX: 100,
        clientY: 15,
        bubbles: true,
      }),
    );
    expect(captureSpy).toHaveBeenCalledWith(1);

    // Remote snapshot changes Comfort -> Away while held before movement -> press is cancelled.
    const remoteHouse: House = {
      ...house,
      schedules: [
        {
          ...must(house.schedules[0]),
          rows: {
            heating: [
              {
                target: null,
                except_areas: [],
                week: [
                  {
                    days: [0, 1, 2, 3, 4, 5, 6],
                    parts: [
                      { begin: { at: 0 }, end: { at: 360 }, value: "eco" },
                      { begin: { at: 360 }, end: { at: 1320 }, value: "away" },
                      { begin: { at: 1320 }, end: { at: 1440 }, value: "eco" },
                    ],
                  },
                ],
              },
            ],
          },
        },
      ],
    };
    pushHouse({
      house: remoteHouse,
      areas: AREAS,
      floors: [{ id: "ground", name: "Ground floor", level: 0 }],
      hints: [],
      has_occupancy: true,
      revision: 2,
    });
    await page.updateComplete;
    await sched.updateComplete;
    await bar.updateComplete;

    // Moving 30px after remote change must NOT restore Comfort or mark unsaved.
    trackWrap.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 1,
        buttons: 1,
        isPrimary: true,
        clientX: 130,
        clientY: 15,
        bubbles: true,
      }),
    );
    await page.updateComplete;
    expect(root.textContent).not.toContain("Unsaved changes");
    expect(barRoot.querySelector('[data-part="1"]')?.textContent).toContain("Away");

    // Also test movement with buttons === 0 clears an armed press.
    const block2 = must(barRoot.querySelector<HTMLButtonElement>('[data-part="1"]'));
    block2.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 2,
        button: 0,
        buttons: 1,
        isPrimary: true,
        clientX: 100,
        clientY: 15,
        bubbles: true,
      }),
    );
    trackWrap.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 2,
        buttons: 0,
        isPrimary: true,
        clientX: 140,
        clientY: 15,
        bubbles: true,
      }),
    );
    await page.updateComplete;
    expect(root.textContent).not.toContain("Unsaved changes");
  });

  test("follows Home Assistant day change overnight when the user has not chosen a day", async () => {
    const { page, gateway, pushHouse, pushSched } = setup();
    await page.updateComplete;
    pushHouse();
    // 2026-12-25 is Friday (weekday 4).
    pushSched(makeScheduleState());
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;
    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    (gateway.previewSchedules as ReturnType<typeof vi.fn>).mockClear();

    // Overnight: HA advances to Saturday 2026-12-26 (weekday 5).
    pushSched({ ...makeScheduleState(), day: "2026-12-26" });
    await page.updateComplete;
    await sched.updateComplete;

    // Must follow HA's day (Sat) and NOT call previewSchedules for next week (2027-01-01).
    expect(gateway.previewSchedules).not.toHaveBeenCalled();
    expect(
      must(sched.shadowRoot).querySelector('[data-day="5"]')?.getAttribute("aria-pressed"),
    ).toBe("true");
  });

  test("tapping a resolved segment opens the winning row from Segment.row", async () => {
    const house: House = {
      ...makeScheduleHouse([
        {
          id: "normal",
          name: "Normal",
          color: null,
          is_enabled: true,
          condition: null,
          rows: {
            in_use: [
              {
                target: "g_first",
                except_areas: [],
                week: [
                  {
                    days: [0, 1, 2, 3, 4, 5, 6],
                    parts: [{ begin: { at: 0 }, end: { at: 1440 }, value: "on" }],
                  },
                ],
              },
              {
                target: "g_second",
                except_areas: [],
                week: [
                  {
                    days: [0, 1, 2, 3, 4, 5, 6],
                    parts: [{ begin: { at: 0 }, end: { at: 1440 }, value: "off" }],
                  },
                ],
              },
            ],
          },
        },
      ]),
      groups: [
        { id: "g_first", name: "First group", icon: null, areas: ["living"] },
        { id: "g_second", name: "Second group", icon: null, areas: ["living"] },
      ],
    };
    const state: ScheduleState = {
      day: "2026-12-25",
      layers: ["normal"],
      today: [
        {
          kind: "in_use",
          area: "living",
          segments: [{ begin: 0, end: 1440, value: "off", layer: "normal", row: "g_second" }],
        },
      ],
      now: [],
    };
    const { page, pushHouse, pushSched } = setup({ house });
    await page.updateComplete;
    pushHouse();
    pushSched(state);
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;
    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    const schedRoot = must(sched.shadowRoot);
    must(schedRoot.querySelector<HTMLButtonElement>('[data-kind="in_use"]')).click();
    await sched.updateComplete;

    const bar = must(schedRoot.querySelector("rp-schedule-bar"));
    await bar.updateComplete;
    must(must(bar.shadowRoot).querySelector<HTMLButtonElement>("button.st")).click();
    await sched.updateComplete;

    const partCard = must(schedRoot.querySelector("rp-schedule-part-card"));
    await partCard.updateComplete;
    expect(must(partCard.shadowRoot).textContent).toContain("Second group");
  });

  test("marks member areas as left out and explains why when their group is excluded", async () => {
    const house = makeScheduleHouse([
      {
        id: "winter",
        name: "Winter",
        color: "#6fb6dc",
        is_enabled: true,
        condition: { kind: "season", options: { from: "11-01", to: "03-31" } },
        rows: {
          heating: [
            {
              target: null,
              except_areas: ["suite"],
              week: [
                {
                  days: [0, 1, 2, 3, 4, 5, 6],
                  parts: [{ begin: { at: 330 }, end: { at: 390 }, value: "comfort" }],
                },
              ],
            },
          ],
        },
      },
      { id: "normal", name: "Normal", color: null, is_enabled: true, condition: null, rows: {} },
    ]);
    const { page, pushHouse } = setup({ house, scheduleError: "unknown_command" });
    await page.updateComplete;
    pushHouse();
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;
    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    const schedRoot = must(sched.shadowRoot);
    must(schedRoot.querySelector<HTMLElement>('[data-layer="winter"]')).click();
    await sched.updateComplete;

    const guestChip = must(schedRoot.querySelector<HTMLButtonElement>('[data-except="guest"]'));
    expect(guestChip.getAttribute("aria-pressed")).toBe("false");
    expect(guestChip.textContent).toContain("Guest suite");
  });

  test("refuses an end time before start visibly, resets the input, and does not enable Save", async () => {
    const house = makeScheduleHouse([
      {
        id: "normal",
        name: "Normal",
        color: null,
        is_enabled: true,
        condition: null,
        rows: {
          heating: [
            {
              target: null,
              except_areas: [],
              week: [
                {
                  days: [0, 1, 2, 3, 4, 5, 6],
                  parts: [
                    { begin: { at: 0 }, end: { at: 360 }, value: "eco" },
                    { begin: { at: 360 }, end: { at: 1320 }, value: "comfort" },
                    { begin: { at: 1320 }, end: { at: 1440 }, value: "eco" },
                  ],
                },
              ],
            },
          ],
        },
      },
    ]);
    const { page, pushHouse } = setup({ house, scheduleError: "unknown_command" });
    await page.updateComplete;
    pushHouse();
    await page.updateComplete;

    const root = must(page.shadowRoot);
    must(root.querySelector<HTMLButtonElement>('[data-tab="schedules"]')).click();
    await page.updateComplete;
    const sched = must(root.querySelector("rp-areas-schedules"));
    await sched.updateComplete;
    const schedRoot = must(sched.shadowRoot);
    must(schedRoot.querySelector<HTMLElement>('[data-layer="normal"]')).click();
    await sched.updateComplete;

    const bar = must(schedRoot.querySelector("rp-schedule-bar"));
    await bar.updateComplete;
    must(must(bar.shadowRoot).querySelector<HTMLButtonElement>('[data-part="1"]')).click();
    await sched.updateComplete;

    const partCard = must(schedRoot.querySelector("rp-schedule-part-card"));
    await partCard.updateComplete;
    const partRoot = must(partCard.shadowRoot);
    const endInput = must(partRoot.querySelector<HTMLInputElement>('input[data-edge="end"]'));
    expect(endInput.value).toBe("22:00");

    endInput.value = "03:00";
    endInput.dispatchEvent(new Event("change"));
    await page.updateComplete;
    await partCard.updateComplete;

    expect(endInput.value).toBe("22:00");
    expect(partRoot.querySelector('[role="alert"]')).not.toBeNull();
    expect(root.textContent).not.toContain("Unsaved changes");
  });
});
