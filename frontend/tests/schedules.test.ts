import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  AreaGroup,
  AreaInfo,
  House,
  ScheduleDays,
  ScheduleImport,
  ScheduleLayer,
  SchedulePart,
  ScheduleRow,
  ScheduleState,
} from "#shared/domain";
import {
  collectTargetPresets,
  detectClimateProblem,
  findNextChangeTime,
  formatPresetWithTemperature,
  isVersatileThermostat,
  readVthermPresetTemperatures,
  resolveAreaPresetTemperature,
  setAreaPresetTemperature,
  setHousePresetTemperature,
  updateByHand,
} from "../src/features/schedules/heating";
import {
  buildHistoryWindow,
  parseTemperatureHistory,
  traceForDayGroup,
  traceToSvgPath,
} from "../src/features/schedules/history";
import {
  addOverrideLayer,
  alignedRows,
  applyDayQuickChoice,
  applyScheduleImport,
  assignDayToGroup,
  barHandles,
  copyDayGroupToDays,
  copyScheduleRow,
  estimateSunMinute,
  findEqualDayGroups,
  formatCondition,
  formatDayGroup,
  formatMinute,
  joinEqualDays,
  mergeDayGroups,
  moveHandle,
  movePart,
  moveRange,
  moveScheduleLayer,
  normalizeWeek,
  paintBelowLayers,
  parseMinute,
  partitionDaysForRows,
  partsToSpans,
  removeScheduleLayer,
  resolveMomentMinute,
  rowFor,
  setRangeValue,
  splitDayFromGroup,
  splitDaysOff,
  splitSpan,
  starterNormalRow,
  toggleDayInGroup,
  toggleExceptArea,
  unassignedDays,
  updateGroupParts,
  updatePartMoment,
  withOwnRow,
} from "../src/features/schedules/logic";
import type { AreasSchedulesView } from "../src/features/schedules/schedules-view";
import { scheduleTextsFor } from "../src/features/schedules/texts";
import type { HouseGateway } from "../src/shared/areas-kit/gateway";
import type { AreasHass } from "../src/shared/areas-kit/hass";
import "#pages/areas";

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
    plugins: ["lights", "heating", "openings", "presence", "schedules"],
    areas: {
      living: { heating: { climate: "climate.living" } },
      office: { heating: { climate: "climate.office", presets: { comfort: 21 } } },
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
      },
    ],
    buildings: [],
    plans: [],
    trackers: [],
    presets: { frost: 7, eco: 17, comfort: 20, boost: 22 },
    by_hand: { minutes: 120, end: "duration" },
    north: 0,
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
    config: { unit_system: { temperature: "°C" } },
    states: {
      "climate.living": {
        state: "heat",
        attributes: {
          friendly_name: "Living thermostat",
          preset_modes: ["eco", "comfort", "boost"],
          preset_temperatures: { eco_temp: 16.5, comfort_temp: 20.5, boost_temp: 22.5 },
          window_manager: { window_state: "on" },
        },
      },
      "climate.office": {
        state: "heat",
        attributes: {
          friendly_name: "Office thermostat",
          preset_modes: ["eco", "comfort", "frost"],
        },
      },
      "climate.guest": {
        state: "heat",
        attributes: {
          friendly_name: "Guest thermostat",
          preset_modes: ["eco", "comfort"],
          timed_preset_manager: {
            is_active: true,
            end_time: new Date(2026, 11, 25, 18, 30, 0).toISOString(),
          },
        },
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
    presets: [],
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
      {
        kind: "heating",
        area: "office",
        segments: [
          { begin: 0, end: 480, value: "eco", layer: "normal", row: null },
          { begin: 480, end: 1290, value: "comfort", layer: "normal", row: null },
          { begin: 1290, end: 1440, value: "eco", layer: "normal", row: null },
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
        temperature: 20.5,
      },
      {
        kind: "heating",
        area: "office",
        value: "22",
        reason: "by_hand",
        layer: null,
        until: "2026-12-25T18:00:00",
        temperature: 22,
      },
      {
        kind: "heating",
        area: "guest",
        value: "eco",
        reason: "paused",
        layer: null,
        until: null,
        temperature: 17,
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

    expect(estimateSunMinute({ at: 420, sun: "sunrise", offset: 30, not_before: 480 })).toBe(480);
    expect(estimateSunMinute({ at: 1080, sun: "sunset", not_after: 975 })).toBe(975);
    expect(resolveMomentMinute({ at: 390, sun: "sunrise" })).toBe(390);
  });

  test("groups, splits, moves, joins, quick-splits weekdays, and weekend edits never change other days", () => {
    const en = scheduleTextsFor("en");
    const de = scheduleTextsFor("de");
    expect(formatDayGroup([0, 1, 2, 3, 4, 5, 6], en)).toBe("Every day");
    expect(formatDayGroup([0], en)).toBe("Mon");
    expect(formatDayGroup([1, 2, 3, 4], en)).toBe("Tue–Fri");
    expect(formatDayGroup([5, 6], en)).toBe("Sat, Sun");
    expect(formatDayGroup([0, 1, 2, 3, 4], de)).toBe("Mo–Fr");

    const baseParts: SchedulePart[] = [{ begin: { at: 0 }, end: { at: 1440 }, value: "comfort" }];
    const everyDay: ScheduleDays[] = [{ days: [0, 1, 2, 3, 4, 5, 6], parts: baseParts }];

    // Quick choices: weekdays + weekend, each day, every day.
    const wknd = applyDayQuickChoice(everyDay, "weekdays_weekend", false);
    expect(wknd.map((g) => g.days)).toEqual([
      [0, 1, 2, 3, 4],
      [5, 6],
    ]);
    // Equal groups are detectable for "Same as Sat, Sun" and can be rejoined explicitly.
    expect(findEqualDayGroups(wknd, 0)).toEqual([1]);
    expect(mergeDayGroups(wknd, 0, 1).map((g) => g.days)).toEqual([[0, 1, 2, 3, 4, 5, 6]]);

    // Editing weekend group NEVER changes Mon–Fri!
    const editedParts: SchedulePart[] = [
      { begin: { at: 0 }, end: { at: 540 }, value: "eco" },
      { begin: { at: 540 }, end: { at: 1440 }, value: "21.5" },
    ];
    const afterWeekendEdit = updateGroupParts(wknd, 1, editedParts);
    expect(afterWeekendEdit[0]?.parts).toEqual(baseParts);
    expect(afterWeekendEdit[1]?.parts).toEqual(editedParts);

    // Split Mon off from Mon–Fri ("Different on some days"), creating Mon, Tue–Fri, Sat, Sun.
    const withMonSplit = splitDaysOff(afterWeekendEdit, 0, [0]);
    expect(withMonSplit.map((g) => g.days)).toEqual([[0], [1, 2, 3, 4], [5, 6]]);
    // Split Sun off from Sat, Sun -> Mon, Tue–Fri, Sat, Sun.
    const fourGroups = splitDaysOff(withMonSplit, 2, [6]);
    expect(fourGroups.map((g) => g.days)).toEqual([[0], [1, 2, 3, 4], [5], [6]]);

    // Moving a day into another group takes it out of its previous group (every day in <= 1 group).
    const movedFri = assignDayToGroup(fourGroups, 2, 4, false);
    expect(movedFri.map((g) => g.days)).toEqual([[0], [1, 2, 3], [4, 5], [6]]);
    const flatDays = movedFri.flatMap((g) => g.days);
    expect(new Set(flatDays).size).toBe(flatDays.length);

    // In an override, removing days leaves them unassigned ("nothing differs").
    const overrideWeek: ScheduleDays[] = [{ days: [0, 1, 2, 3, 4], parts: baseParts }];
    expect(unassignedDays(overrideWeek)).toEqual([5, 6]);
    const removedFri = assignDayToGroup(overrideWeek, 0, 4, true);
    expect(removedFri.map((g) => g.days)).toEqual([[0, 1, 2, 3]]);
    expect(unassignedDays(removedFri)).toEqual([4, 5, 6]);

    // Quick choice: each day produces 7 individual groups.
    const seven = applyDayQuickChoice(wknd, "each_day", false);
    expect(seven.map((g) => g.days)).toEqual([[0], [1], [2], [3], [4], [5], [6]]);

    // normalizeWeek enforces uniqueness and sorting.
    const normalized = normalizeWeek([
      { days: [5, 2, 5], parts: baseParts },
      { days: [2, 3], parts: editedParts },
    ]);
    expect(normalized.map((g) => g.days)).toEqual([[2, 5], [3]]);

    // Legacy helpers still work cleanly.
    const splitSat = splitDayFromGroup(everyDay, 5);
    expect(splitSat.map((e) => e.days)).toEqual([[0, 1, 2, 3, 4, 6], [5]]);
    expect(joinEqualDays(splitSat)).toHaveLength(1);
    const toggled = toggleDayInGroup(everyDay, 0, 6);
    expect(toggled.nextActiveDay).toBe(6);
    expect(partitionDaysForRows([{ target: null, except_areas: [], week: wknd }])).toEqual([
      [0, 1, 2, 3, 4],
      [5, 6],
    ]);
  });

  test("copies day groups to other days and whole rows to other areas", () => {
    const monParts: SchedulePart[] = [{ begin: { at: 0 }, end: { at: 1440 }, value: "21.5" }];
    const otherParts: SchedulePart[] = [{ begin: { at: 0 }, end: { at: 1440 }, value: "eco" }];
    const week: ScheduleDays[] = [
      { days: [0], parts: monParts },
      { days: [1, 2, 3, 4, 5, 6], parts: otherParts },
    ];
    const copiedDays = copyDayGroupToDays(week, 0, [2, 4]);
    expect(copiedDays.map((g) => g.days)).toEqual([[0], [1, 3, 5, 6], [2, 4]]);
    expect(copiedDays[2]?.parts).toEqual(monParts);

    const house = makeScheduleHouse();
    const copiedRow = copyScheduleRow(house, "normal", "heating", null, ["living", "office"]);
    const normalRows = copiedRow.schedules.find((l) => l.id === "normal")?.rows.heating ?? [];
    expect(normalRows.map((r) => r.target)).toEqual([null, "living", "office"]);
    expect(normalRows[1]?.week).toEqual(normalRows[0]?.week);
  });

  test("moves handles, moves whole parts, splits spans, sets As below, and updates moments", () => {
    const parts: SchedulePart[] = [
      { begin: { at: 0 }, end: { at: 390 }, value: "eco" },
      { begin: { at: 390 }, end: { at: 1320 }, value: "comfort" },
      { begin: { at: 1320 }, end: { at: 1440 }, value: "eco" },
    ];
    const spans = partsToSpans(parts);
    const handles = barHandles(spans);
    expect(handles).toHaveLength(2);

    const moved = moveHandle(parts, must(handles[0]), 422);
    expect(moved[0]?.end.at).toBe(420);
    expect(moved[1]?.begin.at).toBe(420);

    expect(moveRange(parts, 1)).toEqual({ min: -385, max: 115 });
    const shifted = movePart(parts, 1, 60);
    expect(shifted[1]?.begin.at).toBe(450);
    expect(shifted[1]?.end.at).toBe(1380);

    const split = splitSpan(parts, 390, 1320, true, "21.5");
    expect(split.parts.some((p) => p.value === "21.5")).toBe(true);

    const cleared = setRangeValue(parts, 390, 1320, null);
    expect(cleared).toHaveLength(2);

    const sunUpdated = updatePartMoment(parts, 1, "begin", { at: 420, sun: "sunrise" });
    expect(sunUpdated[1]?.begin.sun).toBe("sunrise");
    expect(sunUpdated[0]?.end.sun).toBe("sunrise");
  });

  test("paints dimmed lower layers, manages overrides, formats conditions, and applies Chauffage import", () => {
    const house = makeScheduleHouse();
    const en = scheduleTextsFor("en");
    const hass = makeHass();

    const ghost = paintBelowLayers(house.schedules, "guests", "heating", "living", GROUPS, 0);
    expect(ghost.find((g) => g.begin === 330 && g.end === 1320)?.value).toBe("comfort");

    const { house: added, layer } = addOverrideLayer(house, "Holiday");
    expect(added.schedules[0]?.id).toBe(layer.id);
    expect(added.schedules[added.schedules.length - 1]?.condition).toBeNull();

    const moved = moveScheduleLayer(added, 0, 1);
    expect(moved.schedules[1]?.id).toBe(layer.id);
    const removed = removeScheduleLayer(moved, layer.id);
    expect(removed.schedules.some((l) => l.id === layer.id)).toBe(false);

    const toggled = toggleExceptArea(house, "winter", "heating", "living");
    expect(
      toggled.schedules.find((l) => l.id === "winter")?.rows.heating?.[0]?.except_areas,
    ).toContain("living");

    expect(
      formatCondition({ kind: "nobody_home", options: {} }, AREAS, GROUPS, hass, en, "en"),
    ).toBe("Nobody is at home");
    expect(
      formatCondition({ kind: "solar_glare", options: {} }, AREAS, GROUPS, hass, en, "en"),
    ).toContain("solar_glare");

    expect(starterNormalRow("heating", ["comfort", "eco"]).week[0]?.parts).toHaveLength(3);
    // Workdays and the weekend are separate from the beginning.
    expect(starterNormalRow("heating", []).week.map(({ days }) => days)).toEqual([
      [0, 1, 2, 3, 4],
      [5, 6],
    ]);
    expect(starterNormalRow("shutters", []).week[0]?.parts[1]?.begin.sun).toBe("sunrise");

    // Chauffage import takes over schedules, presets, area_presets, and by_hand.
    const imported: ScheduleImport = {
      schedules: [
        {
          id: "normal",
          name: "Normal",
          color: null,
          is_enabled: true,
          condition: null,
          rows: {},
        },
      ],
      areas: ["living"],
      heating: { cellar: "climate.cellar", office: "climate.new" },
      missing: [],
      has_rules: false,
      presets: { comfort: 21, eco: 16.5 },
      area_presets: { office: { comfort: 22 } },
      by_hand: { minutes: 90, end: "earlier" },
    };
    const applied = applyScheduleImport(house, imported);
    expect(applied.presets["comfort"]).toBe(21);
    expect(applied.presets["eco"]).toBe(16.5);
    expect(applied.areas["office"]?.heating?.presets?.["comfort"]).toBe(22);
    expect(applied.by_hand).toEqual({ minutes: 90, end: "earlier" });
    // Areas get the thermostats that only Home Assistant knew, and keep all else.
    expect(applied.areas["cellar"]).toEqual({ heating: { climate: "climate.cellar" } });
    expect(applied.areas["office"]).toEqual({
      ...house.areas["office"],
      heating: { climate: "climate.new", presets: { comfort: 22 } },
    });
  });
});

describe("schedule heating & Versatile Thermostat logic", () => {
  test("reads Versatile Thermostat temperatures and resolves VTherm > area > house precedence and ranges", () => {
    const house = makeScheduleHouse();
    const hass = makeHass();
    const en = scheduleTextsFor("en");

    expect(isVersatileThermostat("climate.living", hass)).toBe(true);
    expect(isVersatileThermostat("climate.office", hass)).toBe(false);
    expect(readVthermPresetTemperatures(hass.states["climate.living"])).toEqual({
      eco: 16.5,
      comfort: 20.5,
      boost: 22.5,
    });

    // Living has its own in Versatile Thermostat, the office in our settings, the guest room none.
    expect(resolveAreaPresetTemperature(house, "living", "comfort", hass)).toBe(20.5);
    expect(resolveAreaPresetTemperature(house, "office", "comfort", hass)).toBe(21);
    expect(resolveAreaPresetTemperature(house, "guest", "comfort", hass)).toBe(20);

    // Multi-area row ("All areas") shows range 20–21°!
    expect(formatPresetWithTemperature(house, null, [], "comfort", hass, en, "en")).toBe(
      "Comfort 20–21°",
    );
    // Single area shows exact value.
    expect(formatPresetWithTemperature(house, "living", [], "comfort", hass, en, "en")).toBe(
      "Comfort 20.5°",
    );
    expect(collectTargetPresets(house, null, hass)).toContain("comfort");

    // Plain-word problem detection from live states.
    expect(detectClimateProblem(hass.states["climate.living"])).toEqual({
      problem: "window_open",
      until: null,
    });
    expect(detectClimateProblem(hass.states["climate.guest"])?.problem).toBe("timed_preset");

    // Heating settings immutable mutations.
    const updatedHand = updateByHand(house, { minutes: 60, end: "earlier" });
    expect(updatedHand.by_hand).toEqual({ minutes: 60, end: "earlier" });
    const updatedHousePreset = setHousePresetTemperature(house, "comfort", 20.5);
    expect(updatedHousePreset.presets["comfort"]).toBe(20.5);
    const updatedArea = setAreaPresetTemperature(house, "guest", "comfort", 18.5);
    expect(updatedArea.areas["guest"]?.heating?.presets?.["comfort"]).toBe(18.5);
    const cleared = setAreaPresetTemperature(updatedArea, "guest", "comfort", undefined);
    expect(cleared.areas["guest"]?.heating?.presets).toBeUndefined();

    // Next change time helper.
    const next = findNextChangeTime(
      [
        { begin: 0, end: 480, value: "eco", layer: "normal", row: null },
        { begin: 480, end: 1290, value: "comfort", layer: "normal", row: null },
        { begin: 1290, end: 1440, value: "eco", layer: "normal", row: null },
      ],
      new Date(2026, 11, 25, 16, 0, 0),
    );
    expect(next).toEqual({ minute: 1290, label: "21:30" });
  });

  test("parses temperature history (max 7 days) and produces SVG sparkline path", () => {
    const now = new Date(2026, 11, 26, 15, 0, 0);
    const win = buildHistoryWindow(now, 30); // clamped to 7 days
    const diffDays = (Date.parse(win.endIso) - Date.parse(win.startIso)) / 86_400_000;
    expect(diffDays).toBe(7);

    const t1 = new Date(2026, 11, 26, 6, 0, 0).getTime() / 1000;
    const t2 = new Date(2026, 11, 26, 12, 0, 0).getTime() / 1000;
    const parsed = parseTemperatureHistory(
      {
        "climate.living": [
          { s: "heat", a: { current_temperature: 17.5 }, lu: t1 },
          { s: "unavailable", a: {}, lu: t1 + 60 },
          { s: "heat", a: { current_temperature: 21.0 }, lu: t2 },
        ],
      },
      now,
    );
    const todayWeekday = (now.getDay() + 6) % 7;
    const trace = must(
      traceForDayGroup(parsed.get("climate.living"), [todayWeekday], todayWeekday),
    );
    expect(trace.min).toBe(17.5);
    expect(trace.max).toBe(21);
    expect(traceToSvgPath(trace)).toMatch(/^M[\d.]+ [\d.]+ L/);
  });
});

test("shows all rooms day by day, and changes only the days that one sees", async () => {
  const parts = (value: string) => [{ begin: { at: 0 }, end: { at: 1440 }, value }];
  const everyDay = [{ days: [0, 1, 2, 3, 4, 5, 6], parts: parts("eco") }];
  const divided = [
    { days: [0], parts: parts("comfort") },
    { days: [1, 2, 3, 4, 5, 6], parts: parts("eco") },
  ];
  const rows = [
    { target: "living", except_areas: [], week: everyDay },
    { target: "office", except_areas: [], week: divided },
  ];
  expect(alignedRows(rows)[0]?.week).toEqual([
    { days: [0], parts: parts("eco") },
    { days: [1, 2, 3, 4, 5, 6], parts: parts("eco") },
  ]);
  expect(alignedRows(rows)[1]?.week).toEqual(divided);

  const view = document.createElement("rp-schedule-day-rows");
  const layer = { id: "normal", name: "", color: null, is_enabled: true, condition: null };
  const activeLayer: ScheduleLayer = { ...layer, rows: { heating: rows } };
  const house = makeScheduleHouse([activeLayer]);
  const edits: (readonly ScheduleRow[])[] = [];
  view.addEventListener("rows-edit", (e) =>
    edits.push((e as CustomEvent<readonly ScheduleRow[]>).detail),
  );
  const texts = scheduleTextsFor("en");
  Object.assign(view, { house, areas: AREAS, activeLayer, allLayers: [activeLayer], texts });
  view.rows = alignedRows(rows);
  document.body.append(view);
  await view.updateComplete;
  const root = must(view.shadowRoot);
  expect(root.querySelectorAll("section")).toHaveLength(2);
  const bars = [...root.querySelectorAll("rp-schedule-bar")];
  expect(bars.map(({ label }) => label)).toEqual([
    "Living room",
    "Office",
    "Living room",
    "Office",
  ]);
  must(root.querySelector<HTMLElement>('.head [data-day="0"]')).click();
  await view.updateComplete;
  must(root.querySelector<HTMLElement>('[data-group="0"][data-day="1"]')).click();
  expect(edits[0]?.map(({ week }) => week.map(({ days }) => days))).toEqual([
    [
      [0, 1],
      [2, 3, 4, 5, 6],
    ],
    [
      [0, 1],
      [2, 3, 4, 5, 6],
    ],
  ]);
  view.remove();
});

describe("<rp-areas-schedules> component", () => {
  async function mountSchedules(
    options: {
      house?: House;
      hass?: AreasHass;
      gateway?: Partial<HouseGateway>;
      scheduleState?: ScheduleState;
    } = {},
  ): Promise<{
    el: AreasSchedulesView;
    edits: House[];
  }> {
    const el = document.createElement("rp-areas-schedules");
    const edits: House[] = [];
    el.house = options.house ?? makeScheduleHouse();
    el.areas = AREAS;
    el.source = options.hass ?? makeHass();
    el.scheduleState = options.scheduleState ?? makeScheduleState();
    el.gateway = {
      subscribe: vi.fn(async () => () => undefined),
      save: vi.fn(async () => ({ revision: 1 })),
      suggest: vi.fn(async () => ({})),
      draft: vi.fn(async () => el.house),
      updateArea: vi.fn(async () => undefined),
      setEntityArea: vi.fn(async () => undefined),
      toggleLight: vi.fn(async () => undefined),
      setCoverPosition: vi.fn(async () => undefined),
      ...options.gateway,
    };
    el.addEventListener("house-edit", (e) => {
      const next = (e as CustomEvent<House>).detail;
      edits.push(next);
      el.house = next;
    });
    el.addEventListener("schedule-drag-update", (e) => {
      const next = (e as CustomEvent<House>).detail;
      edits.push(next);
      el.house = next;
    });
    document.body.appendChild(el);
    await el.updateComplete;
    return { el, edits };
  }

  test("has only Heating and Shutters kinds (no in_use), renders Right now hold actions, paused, and problems", async () => {
    const holdThermostat = vi.fn(async () => undefined);
    const releaseThermostat = vi.fn(async () => undefined);
    const pauseThermostat = vi.fn(async () => undefined);
    const { el } = await mountSchedules({
      gateway: { holdThermostat, releaseThermostat, pauseThermostat },
    });
    const root = must(el.shadowRoot);

    const kindButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-kind]")].map(
      (b) => b.dataset["kind"],
    );
    expect(kindButtons).toEqual(["heating", "shutters"]);

    const nowCard = must(root.querySelector("rp-schedule-now-card"));
    await nowCard.updateComplete;
    const nowRoot = must(nowCard.shadowRoot);
    expect(nowRoot.textContent).toContain("Window is open");
    expect(nowRoot.textContent).toContain("Boost until");
    expect(nowRoot.textContent).toContain("Schedule paused");

    // Click "+30 min" and "Back to schedule" on the manual hold (office).
    must(nowRoot.querySelector<HTMLButtonElement>('[data-minutes="30"]')).click();
    expect(holdThermostat).toHaveBeenCalledWith("climate.office", { minutes: 30 });

    must(nowRoot.querySelector<HTMLButtonElement>(".act-pill.danger")).click();
    expect(releaseThermostat).toHaveBeenCalledWith("climate.office");

    // Click "Resume" on paused thermostat (guest).
    must(nowRoot.querySelector<HTMLButtonElement>('[data-entity="climate.guest"]')).click();
    expect(pauseThermostat).toHaveBeenCalledWith("climate.guest", false);
  });

  test("edits day groups freely via round chips, edits heating Preset/Temperature/Off, and leaves other days untouched", async () => {
    const { el, edits } = await mountSchedules();
    const root = must(el.shadowRoot);

    // Select Normal layer via layers list.
    const layersList = must(root.querySelector("rp-schedule-layers-list"));
    await layersList.updateComplete;
    must(must(layersList.shadowRoot).querySelector<HTMLElement>('[data-layer="normal"]')).click();
    await el.updateComplete;

    const rowGroup = must(root.querySelector("rp-schedule-row-group"));
    await rowGroup.updateComplete;
    const rgRoot = must(rowGroup.shadowRoot);

    // Two day groups initially: Mon–Fri and Sat, Sun.
    const bars = rgRoot.querySelectorAll("rp-schedule-bar");
    expect(bars).toHaveLength(2);

    // Tap second bar (Sat, Sun) label to open 7 round day chips.
    await must(bars[1]).updateComplete;
    must(must(bars[1]?.shadowRoot).querySelector<HTMLButtonElement>(".label-btn")).click();
    await rowGroup.updateComplete;
    expect(rgRoot.querySelectorAll('[data-day-popover="1"] .day-dot')).toHaveLength(7);

    // Click the middle segment of Sat, Sun and switch it to Temperature = 21.5°!
    const satComfort = must(
      must(bars[1]?.shadowRoot).querySelector<HTMLButtonElement>('[data-begin="480"]'),
    );
    satComfort.click();
    await el.updateComplete;

    const partCard = must(root.querySelector("rp-schedule-part-card"));
    await partCard.updateComplete;
    const partRoot = must(partCard.shadowRoot);
    // Shows multi-area temperature range on Comfort chip ("Comfort 20–21°").
    expect(partRoot.textContent).toContain("Comfort 20–21°");

    // Switch to Temperature mode and step up by +0.5.
    must(partRoot.querySelector<HTMLButtonElement>('[data-hmode="temperature"]')).click();
    await el.updateComplete;
    await partCard.updateComplete;
    const incBtn = must(partRoot.querySelector<HTMLButtonElement>('[data-delta="0.5"]'));
    incBtn.click();
    await el.updateComplete;

    const latestNormal = must(edits[edits.length - 1]).schedules.find((l) => l.id === "normal");
    const row = must(latestNormal?.rows.heating?.[0]);
    // Mon–Fri stayed completely unchanged ("comfort"), while Sat, Sun now has a numeric temperature!
    expect(row.week[0]?.parts[1]?.value).toBe("comfort");
    expect(Number(row.week[1]?.parts[1]?.value)).toBeGreaterThan(20);
  });

  const known: ScheduleState["presets"] = [
    { area: null, source: "house", usual: { comfort: 20, eco: 17 }, now: { comfort: 20 } },
    { area: "living", source: "versatile", usual: { comfort: 20.5 }, now: { comfort: 22 } },
  ];

  /** The table of preset temperatures, with one line for each area. */
  async function presetTable(el: AreasSchedulesView) {
    await el.updateComplete;
    const table = must(must(el.shadowRoot).querySelector("rp-schedule-presets"));
    await table.updateComplete;
    const field = (area: string, preset: string) =>
      must(
        must(table.shadowRoot).querySelector<HTMLInputElement>(
          `input[data-area="${area}"][data-preset="${preset}"]`,
        ),
      );
    const type = (area: string, preset: string, value: string) => {
      const input = field(area, preset);
      input.value = value;
      input.dispatchEvent(new Event("change"));
    };
    return { field, type };
  }
  const select = (el: AreasSchedulesView, id: string | null) => {
    (el as unknown as { selectedLayerId: string | null }).selectedLayerId = id;
  };

  test("how long changes by hand last is set for the whole house, not for a schedule", async () => {
    const { el, edits } = await mountSchedules();
    const root = must(el.shadowRoot);
    const card = must(root.querySelector("rp-schedule-by-hand"));
    await card.updateComplete;
    const press = async (selector: string) => {
      must(must(card.shadowRoot).querySelector<HTMLButtonElement>(selector)).click();
      await el.updateComplete;
      await card.updateComplete;
    };
    await press('[data-minutes="60"]');
    await press('[data-end="next"]');
    expect(edits[edits.length - 1]?.by_hand).toEqual({ minutes: 60, end: "next" });
    // Until the next change, there is no duration to choose.
    expect(must(card.shadowRoot).querySelector("[data-minutes]")).toBeNull();
    select(el, "normal");
    await el.updateComplete;
    expect(root.querySelector("rp-schedule-by-hand")).toBeNull();
  });

  test("usual temperatures: ours are saved with the house, Versatile Thermostat's go there", async () => {
    const setPresetTemperature = vi.fn(async () => undefined);
    const { el, edits } = await mountSchedules({
      gateway: { setPresetTemperature },
      scheduleState: { ...makeScheduleState(), presets: known },
    });
    select(el, "normal");
    const { field, type } = await presetTable(el);
    // What it usually is, not what an override has made of it right now.
    expect(field("living", "comfort").value).toBe("20.5");
    type("living", "comfort", "21");
    expect(setPresetTemperature).toHaveBeenCalledWith("living", "comfort", 21);
    expect(edits).toHaveLength(0);
    type("guest", "comfort", "18.5");
    expect(edits[edits.length - 1]?.areas["guest"]?.heating?.presets).toEqual({ comfort: 18.5 });
    type("", "eco", "16");
    expect(edits[edits.length - 1]?.presets["eco"]).toBe(16);
  });

  test("an override can change temperatures, and empty means as usual", async () => {
    const state = { ...makeScheduleState(), presets: known };
    const { el, edits } = await mountSchedules({ scheduleState: state });
    const override = must(el.house.schedules.find(({ condition }) => condition !== null));
    select(el, override.id);
    const { field, type } = await presetTable(el);
    const presets = () =>
      edits[edits.length - 1]?.schedules.find(({ id }) => id === override.id)?.presets;
    expect(field("living", "comfort").value).toBe("");
    expect(field("living", "comfort").placeholder).toBe("20.5");
    type("", "comfort", "22");
    expect(presets()).toEqual([{ target: null, temperatures: { comfort: 22 } }]);
    await el.updateComplete;
    (await presetTable(el)).type("", "comfort", "");
    expect(presets()).toBeUndefined();
  });

  test("manual overrides switch live via gateway, unsaved ones say Save first, automatic ones show badges, and preview is separate", async () => {
    const base = makeScheduleHouse();
    const manualSaved: ScheduleLayer = {
      id: "party",
      name: "Party",
      color: "#e09f3e",
      is_enabled: true,
      condition: { kind: "manual", options: {} },
      rows: {},
    };
    const manualUnsaved: ScheduleLayer = {
      id: "draft_manual",
      name: "Draft manual",
      color: "#7fc49a",
      is_enabled: true,
      condition: { kind: "manual", options: {} },
      rows: {},
    };
    const house = { ...base, schedules: [manualSaved, manualUnsaved, ...base.schedules] };
    const activateSchedule = vi.fn(async () => undefined);
    const previewSchedules = vi.fn(async () => []);
    const { el } = await mountSchedules({
      house,
      gateway: { activateSchedule, previewSchedules },
    });
    el.savedManualLayerIds = ["party"];
    await el.updateComplete;

    const list = must(must(el.shadowRoot).querySelector("rp-schedule-layers-list"));
    await list.updateComplete;
    const listRoot = must(list.shadowRoot);

    // Only the saved manual override gets a real switch; unsaved manual says "Save first".
    const switches = listRoot.querySelectorAll('button[role="switch"]');
    expect(switches).toHaveLength(1);
    expect(switches[0]?.getAttribute("aria-label")).toBe("Party");
    expect(switches[0]?.getAttribute("aria-checked")).toBe("false");

    const draftRow = must(listRoot.querySelector('[data-layer="draft_manual"]'));
    expect(draftRow.textContent).toContain("Save first");

    // Automatic overrides show live status badges ("Applies now" / "Inactive"), never a switch.
    const winterRow = must(listRoot.querySelector('[data-layer="winter"]'));
    expect(winterRow.querySelector('[role="switch"]')).toBeNull();
    expect(winterRow.textContent).toContain("Applies now");

    const guestsRow = must(listRoot.querySelector('[data-layer="guests"]'));
    expect(guestsRow.querySelector('[role="switch"]')).toBeNull();
    expect(guestsRow.textContent).toContain("Inactive");

    // Flipping the manual override switch calls activateSchedule and shows optimistic state briefly.
    (switches[0] as HTMLButtonElement).click();
    await el.updateComplete;
    await list.updateComplete;
    expect(activateSchedule).toHaveBeenCalledWith("party", true);
    expect(switches[0]?.getAttribute("aria-checked")).toBe("true");
    // Does not start trial preview.
    expect(must(el.shadowRoot).querySelector(".trial-banner")).toBeNull();

    // Preview eye button is separate and starts trial preview without calling activateSchedule.
    const previewBtn = must(
      listRoot.querySelector<HTMLButtonElement>('[data-trial-layer="winter"]'),
    );
    previewBtn.click();
    await el.updateComplete;
    await list.updateComplete;
    expect(activateSchedule).toHaveBeenCalledTimes(1);
    expect(must(el.shadowRoot).querySelector(".trial-banner")).not.toBeNull();

    // Clicking "Back to now" ends trial preview.
    must(must(el.shadowRoot).querySelector<HTMLButtonElement>(".trial-banner button")).click();
    await el.updateComplete;
    expect(must(el.shadowRoot).querySelector(".trial-banner")).toBeNull();

    // If that fails, the switch goes back, and the page hears why.
    const failingActivate = vi.fn(async () => {
      throw { code: "not_found" };
    });
    const { el: el2 } = await mountSchedules({
      house: { ...base, schedules: [manualSaved, ...base.schedules] },
      gateway: { activateSchedule: failingActivate },
    });
    const list2 = must(must(el2.shadowRoot).querySelector("rp-schedule-layers-list"));
    await list2.updateComplete;
    const sw2 = must(must(list2.shadowRoot).querySelector<HTMLButtonElement>('[role="switch"]'));
    const failed = vi.fn();
    el2.addEventListener("schedule-failed", (event) => failed((event as CustomEvent).detail));
    sw2.click();
    await Promise.resolve();
    await Promise.resolve();
    await el2.updateComplete;
    await list2.updateComplete;
    expect(failingActivate).toHaveBeenCalledWith("party", true);
    expect(failed).toHaveBeenCalledWith({ code: "not_found" });
    expect(sw2.getAttribute("aria-checked")).toBe("false");
  });

  test("loads temperature history only when switched on and draws sparklines", async () => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const morning =
      new Date(now.getFullYear(), now.getMonth(), now.getDate(), 6, 0, 0).getTime() / 1000;
    const noon =
      new Date(now.getFullYear(), now.getMonth(), now.getDate(), 11, 0, 0).getTime() / 1000;
    const fetchTemperatureHistory = vi.fn(async () => ({
      "climate.living": [
        { s: "heat", a: { current_temperature: 18.0 }, lu: morning },
        { s: "heat", a: { current_temperature: 20.5 }, lu: noon },
      ],
    }));
    const state = { ...makeScheduleState(), day: todayStr };
    const { el } = await mountSchedules({
      gateway: { fetchTemperatureHistory },
      scheduleState: state,
    });
    const root = must(el.shadowRoot);

    // Never fetched before user enables History!
    expect(fetchTemperatureHistory).not.toHaveBeenCalled();

    must(root.querySelector<HTMLButtonElement>('[data-act="toggle-history"]')).click();
    await Promise.resolve();
    await el.updateComplete;
    await el.updateComplete;

    expect(fetchTemperatureHistory).toHaveBeenCalledOnce();
    const bar = must(root.querySelector("rp-schedule-bar"));
    await bar.updateComplete;
    expect(must(bar.shadowRoot).querySelector(".hist-svg")).not.toBeNull();
  });
});

describe("the schedules of one room", () => {
  const layerRow = (house: House, layer: string, area: string) =>
    house.schedules.find(({ id }) => id === layer)?.rows.heating?.find((r) => r.target === area);

  test("its own times begin as what counts for it so far", () => {
    const house = makeScheduleHouse();
    const rows = must(house.schedules[2]?.rows.heating);
    expect(rowFor(rows, "living", house.groups)?.target).toBeNull();
    const own = withOwnRow(house, "normal", "heating", "living", ["comfort"]);
    expect(layerRow(own, "normal", "living")?.week).toEqual(rows[0]?.week);
    // Twice changes nothing.
    expect(withOwnRow(own, "normal", "heating", "living", ["comfort"])).toEqual(own);
    // Winter leaves the office out, so it starts with something small.
    const winter = withOwnRow(house, "winter", "heating", "office", ["comfort"]);
    expect(layerRow(winter, "winter", "office")?.week[0]?.parts).toHaveLength(1);
    const empty = { ...house, schedules: [{ ...must(house.schedules[2]), rows: {} }] };
    const first = withOwnRow(empty, "normal", "heating", "guest", ["eco", "comfort"]);
    expect(layerRow(first, "normal", "guest")?.week.length).toBeGreaterThan(0);
  });

  async function open(
    areaId: string,
    state?: Partial<ScheduleState>,
    options: { house?: House; kind?: "heating" | "shutters"; savedManualLayerIds?: string[] } = {},
  ) {
    const el = document.createElement("rp-room-schedule");
    const gateway = {
      pauseThermostat: vi.fn(async () => undefined),
      setPresetTemperature: vi.fn(async () => undefined),
      activateSchedule: vi.fn(async () => undefined),
    } as unknown as HouseGateway;
    Object.assign(el, {
      ...{
        house: options.house ?? makeScheduleHouse(),
        areas: AREAS,
        areaId,
        kind: options.kind ?? "heating",
        source: makeHass(),
        gateway,
        savedManualLayerIds: options.savedManualLayerIds,
      },
      scheduleState: {
        ...{ day: "2026-12-25", layers: ["normal"], today: [], presets: [] },
        now: [
          {
            ...{ kind: options.kind ?? "heating", area: areaId, value: "eco", reason: "schedule" },
            ...{ layer: "normal", until: null, temperature: 17 },
          },
        ],
        ...state,
      },
    });
    const edits: House[] = [];
    el.addEventListener("house-edit", (event) => edits.push((event as CustomEvent<House>).detail));
    document.body.append(el);
    await el.updateComplete;
    return { el, root: must(el.shadowRoot), edits, gateway };
  }

  test("shows what it shares, and lets it have its own", async () => {
    const { el, root, edits, gateway } = await open("living");
    const sections = [...root.querySelectorAll<HTMLElement>("section")];
    // With no active override, the usual week comes first, then inactive overrides quietly below.
    expect(sections.map(({ dataset }) => dataset["layer"])).toEqual(["normal", "guests", "winter"]);
    expect(sections[0]?.textContent).toContain("As in all rooms");
    expect(sections[0]?.querySelectorAll("rp-schedule-bar")).toHaveLength(2);
    expect(sections[1]?.classList.contains("quiet")).toBe(true);
    expect(sections[1]?.textContent).toContain("Changes nothing");
    expect(root.querySelector("rp-schedule-row-group")).toBeNull();

    must(sections[0]?.querySelector<HTMLElement>("button.lnk")).click();
    el.house = must(edits[0]);
    await el.updateComplete;
    expect(root.querySelectorAll("rp-schedule-row-group")).toHaveLength(1);

    const card = must(root.querySelector("rp-schedule-now-card"));
    await card.updateComplete;
    must(card.shadowRoot?.querySelector<HTMLElement>("[data-pause]")).click();
    expect(gateway.pauseThermostat).toHaveBeenCalledWith("climate.living", true);
  });

  test("shows Today bar with legend, puts active overrides first and open, lists preset changes, and switches manual overrides", async () => {
    const base = makeScheduleHouse();
    const christmas: ScheduleLayer = {
      id: "christmas",
      name: "Christmas",
      color: "#e07878",
      is_enabled: true,
      condition: { kind: "manual", options: {} },
      presets: [{ target: null, temperatures: { comfort: 22.5 } }],
      rows: {
        heating: [
          {
            target: "living",
            except_areas: [],
            week: [
              {
                days: [0, 1, 2, 3, 4, 5, 6],
                parts: [{ begin: { at: 1200 }, end: { at: 1440 }, value: "comfort" }],
              },
            ],
          },
        ],
      },
    };
    const house = { ...base, schedules: [christmas, ...base.schedules] };
    const { el, root, edits, gateway } = await open(
      "living",
      {
        layers: ["christmas", "normal"],
        today: [
          {
            kind: "heating",
            area: "living",
            segments: [
              { begin: 0, end: 1200, value: "eco", layer: "normal", row: null },
              { begin: 1200, end: 1440, value: "comfort", layer: "christmas", row: "living" },
            ],
          },
        ],
        presets: [
          {
            area: "living",
            source: "house",
            usual: { comfort: 21.5, eco: 17 },
            now: { comfort: 22.5, eco: 17 },
          },
        ],
      },
      { house, savedManualLayerIds: ["christmas"] },
    );

    // Today bar appears first with a legend naming both involved schedules.
    const todayBlock = must(root.querySelector("[data-today]"));
    const todayBar = must(todayBlock.querySelector("rp-schedule-bar"));
    expect(todayBar.label).toBe("Today");
    expect(todayBlock.querySelector(".legend")?.textContent).toContain("Christmas");
    expect(todayBlock.querySelector(".legend")?.textContent).toContain("Normal");

    // Active override comes directly after Today and is open; inactive overrides are quiet below Normal.
    const sections = [...root.querySelectorAll<HTMLElement>("section")];
    expect(sections.map(({ dataset }) => dataset["layer"])).toEqual([
      "christmas",
      "normal",
      "guests",
      "winter",
    ]);
    expect(sections[0]?.classList.contains("active-override")).toBe(true);
    expect(sections[0]?.textContent).toContain("Applies now");
    expect(sections[0]?.querySelector("rp-schedule-row-group")).not.toBeNull();
    expect(sections[0]?.textContent).toContain("Comfort 22.5°");
    expect(sections[2]?.classList.contains("quiet")).toBe(true);
    expect(sections[2]?.querySelector("rp-schedule-bar")).toBeNull();

    // Expanding an inactive override reveals its bars.
    must(sections[3]?.querySelector<HTMLButtonElement>("button.toggle")).click();
    await el.updateComplete;
    expect(sections[3]?.querySelectorAll("rp-schedule-bar").length).toBeGreaterThan(0);

    // Manual switch in room schedule activates/deactivates directly.
    const sw = must(sections[0]?.querySelector<HTMLButtonElement>('button[role="switch"]'));
    expect(sw.getAttribute("aria-checked")).toBe("true");
    sw.click();
    expect(gateway.activateSchedule).toHaveBeenCalledWith("christmas", false);

    // Room presets tile shows current 22.5° prominently with "Christmas: 22.5°, usually" and edits usual value.
    const tiles = must(root.querySelector("rp-room-presets"));
    await tiles.updateComplete;
    const tile = must(tiles.shadowRoot?.querySelector("label.overridden"));
    expect(tile.querySelector(".value.now")?.textContent?.trim()).toBe("22.5°");
    expect(tile.textContent).toContain("Christmas: 22.5°, usually");
    const input = must(tile.querySelector<HTMLInputElement>('input[data-preset="comfort"]'));
    input.value = "21";
    input.dispatchEvent(new Event("change"));
    expect(edits[0]?.areas["living"]?.heating?.presets?.["comfort"]).toBe(21);
  });

  test("shows Today bar for shutters as well", async () => {
    const { root } = await open(
      "living",
      {
        layers: ["winter", "normal"],
        today: [
          {
            kind: "shutters",
            area: "living",
            segments: [
              { begin: 0, end: 480, value: "0", layer: "normal", row: null },
              { begin: 480, end: 1200, value: "100", layer: "winter", row: null },
            ],
          },
        ],
      },
      { kind: "shutters" },
    );
    const todayBlock = must(root.querySelector("[data-today]"));
    expect(must(todayBlock.querySelector("rp-schedule-bar")).label).toBe("Today");
    expect(todayBlock.querySelector(".legend")?.textContent).toContain("Winter");
  });

  test("presets change where they are kept", async () => {
    const change = async (state: Partial<ScheduleState>) => {
      const opened = await open("office", state);
      const tiles = must(opened.root.querySelector("rp-room-presets"));
      await tiles.updateComplete;
      const input = must(
        tiles.shadowRoot?.querySelector<HTMLInputElement>('[data-preset="comfort"]'),
      );
      const before = input.value;
      input.value = "22.5";
      input.dispatchEvent(new Event("change"));
      return { ...opened, before };
    };
    const here = await change({});
    expect(here.before).toBe("21");
    expect(here.edits[0]?.areas["office"]?.heating?.presets?.["comfort"]).toBe(22.5);

    const usual = { comfort: 20.5 };
    const there = await change({
      presets: [{ area: "office", source: "versatile", usual, now: usual }],
    });
    expect(there.before).toBe("20.5");
    expect(there.edits).toEqual([]);
    expect(there.gateway.setPresetTemperature).toHaveBeenCalledWith("office", "comfort", 22.5);
  });
});
