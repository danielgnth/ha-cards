import { afterEach, describe, expect, test, vi } from "vitest";
import {
  buildWeekRows,
  clampStepTemperature,
  classifyHeatingValue,
  formatDegreeRange,
  formatDegrees,
  formatHeatingValue,
  formatProblemText,
  formatTemperatureValue,
  heatingValueColor,
  holdSpanForDay,
  minuteOnDayToIso,
  OFF_COLOR,
  parseTemperatureString,
  resolveNextChangeTarget,
  resolveStatus,
  type ThermostatPauseDetail,
  type ThermostatScheduleBlock,
  temperatureColor,
  thermostatTextsFor,
} from "#features/thermostat";
import type { ThermostatHoldDetail, ThermostatSchedule } from "#shared/domain";
import "#features/thermostat";

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Expected value");
  return value;
}

const NOW = new Date(2026, 11, 26, 14, 30, 0); // Sat 2026-12-26 14:30 local

function makeSchedule(overrides: Partial<ThermostatSchedule> = {}): ThermostatSchedule {
  const todaySegments = [
    { begin: 0, end: 390, value: "eco", layer: "normal", row: null },
    { begin: 390, end: 1320, value: "comfort", layer: "normal", row: null },
    { begin: 1320, end: 1440, value: "eco", layer: "normal", row: null },
  ];
  return {
    entity: "climate.living",
    area: "living",
    week: [
      { date: "2026-12-26", segments: todaySegments },
      { date: "2026-12-27", segments: todaySegments },
      { date: "2026-12-28", segments: todaySegments },
    ],
    layers: [
      { id: "normal", name: "Normal", color: null, is_enabled: true, condition: null, rows: {} },
    ],
    now: {
      kind: "heating",
      area: "living",
      value: "comfort",
      reason: "schedule",
      layer: "normal",
      until: new Date(2026, 11, 26, 22, 0, 0).toISOString(),
      temperature: 20.5,
    },
    planned: {
      kind: "heating",
      area: "living",
      value: "comfort",
      reason: "schedule",
      layer: "normal",
      until: new Date(2026, 11, 26, 22, 0, 0).toISOString(),
      temperature: 20.5,
    },
    next: {
      kind: "heating",
      area: "living",
      value: "eco",
      reason: "schedule",
      layer: "normal",
      until: new Date(2026, 11, 26, 22, 0, 0).toISOString(),
      temperature: 17,
    },
    hold: null,
    is_paused: false,
    presets: [
      { value: "frost", temperature: 7 },
      { value: "eco", temperature: 17 },
      { value: "comfort", temperature: 20.5 },
      { value: "boost", temperature: 22.5 },
    ],
    minimum: 7,
    maximum: 30,
    step: 0.5,
    problem: null,
    problem_until: null,
    ...overrides,
  };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("thermostat pure logic", () => {
  test("classifies, parses, and formats heating values and temperature ranges", () => {
    expect(classifyHeatingValue("off")).toBe("off");
    expect(classifyHeatingValue("21.5")).toBe("temperature");
    expect(classifyHeatingValue("comfort")).toBe("preset");

    expect(parseTemperatureString("21.5")).toBe(21.5);
    expect(parseTemperatureString("21,5")).toBe(21.5);
    expect(parseTemperatureString("abc")).toBeNull();

    expect(formatTemperatureValue(20.0)).toBe("20");
    expect(formatTemperatureValue(21.5)).toBe("21.5");
    expect(formatDegrees(20.5, "en")).toBe("20.5°");
    expect(formatDegrees(20.5, "de")).toBe("20,5°");
    expect(formatDegreeRange([20, 20], "en")).toBe("20°");
    expect(formatDegreeRange([20, 21, 20.5], "en")).toBe("20–21°");
    expect(formatDegreeRange([19.5, 21.5], "de")).toBe("19,5–21,5°");

    const en = thermostatTextsFor("en");
    expect(formatHeatingValue("comfort", 20.5, en, "en")).toBe("Comfort 20.5°");
    expect(formatHeatingValue("21.5", 21.5, en, "en")).toBe("21.5°");
    expect(formatHeatingValue("off", null, en, "en")).toBe("Off");
  });

  test("maps temperatures onto a calm distinguishable scale and off to gray", () => {
    expect(heatingValueColor("off")).toBe(OFF_COLOR);
    const frost = temperatureColor(7);
    const eco = temperatureColor(17);
    const comfort = temperatureColor(20.5);
    const boost = temperatureColor(23);
    expect(new Set([frost, eco, comfort, boost, OFF_COLOR]).size).toBe(5);
    // Fahrenheit values convert onto the same scale (68°F == 20°C).
    expect(heatingValueColor("68", 68, "°F")).toBe(temperatureColor(20));
  });

  test("formats status lines, problems, hold spans, and clock times", () => {
    const en = thermostatTextsFor("en");
    const de = thermostatTextsFor("de");

    const normal = makeSchedule();
    expect(resolveStatus(normal, en, "en", NOW).primary).toBe(
      "Comfort 20.5° until 22:00, then Eco",
    );
    expect(resolveStatus(normal, de, "de", NOW).primary).toBe(
      "Komfort 20,5° bis 22:00, danach Eco",
    );

    const held = makeSchedule({
      now: {
        kind: "heating",
        area: "living",
        value: "22",
        reason: "by_hand",
        layer: null,
        until: new Date(2026, 11, 26, 17, 0, 0).toISOString(),
        temperature: 22,
      },
      hold: {
        value: "22",
        since: new Date(2026, 11, 26, 14, 0, 0).toISOString(),
        until: new Date(2026, 11, 26, 17, 0, 0).toISOString(),
      },
    });
    expect(resolveStatus(held, en, "en", NOW).primary).toBe(
      "By hand: 22° until 17:00, then Comfort",
    );
    expect(resolveNextChangeTarget(held, en, NOW)?.label).toBe("Until 22:00 (next change)");

    // When hold already ends at next change, button is omitted.
    const heldUntilNext = makeSchedule({
      hold: {
        value: "22",
        since: new Date(2026, 11, 26, 14, 0, 0).toISOString(),
        until: new Date(2026, 11, 26, 22, 0, 0).toISOString(),
      },
    });
    expect(resolveNextChangeTarget(heldUntilNext, en, NOW)).toBeNull();

    const span = holdSpanForDay(held.hold, "2026-12-26");
    expect(span).toEqual({ begin: 14 * 60, end: 17 * 60, endsOnDay: true, startsBeforeDay: false });
    expect(holdSpanForDay(held.hold, "2026-12-27")).toBeNull();

    expect(formatProblemText("window_open", null, en, NOW)).toBe("Window is open");
    expect(
      formatProblemText("timed_preset", new Date(2026, 11, 26, 18, 30, 0).toISOString(), en, NOW),
    ).toBe("Boost until 18:30");
    expect(formatProblemText("central_mode", null, de, NOW)).toBe(
      "Zentraler Frostschutz ist aktiv",
    );

    const draggedIso = must(minuteOnDayToIso("2026-12-26", 18 * 60, NOW));
    expect(new Date(draggedIso).getHours()).toBe(18);
    expect(clampStepTemperature(32, 7, 30, 0.5)).toBe(30);
    expect(buildWeekRows(normal.week, en)[0]?.label).toBe("Today");
  });
});

describe("<rp-thermostat-schedule> element", () => {
  async function mountBlock(
    schedule: ThermostatSchedule | null,
    props: Partial<ThermostatScheduleBlock> = {},
  ): Promise<ThermostatScheduleBlock> {
    const el = document.createElement("rp-thermostat-schedule");
    el.now = NOW;
    el.schedule = schedule;
    Object.assign(el, props);
    document.body.appendChild(el);
    await el.updateComplete;
    return el;
  }

  test("renders nothing when schedule is null", async () => {
    const el = await mountBlock(null);
    expect(must(el.shadowRoot).querySelector(".wrap")).toBeNull();
  });

  test("unfolds temporary change controls and emits hold, pause, and open-schedules", async () => {
    const el = await mountBlock(makeSchedule(), { canOpenSchedules: true });
    const root = must(el.shadowRoot);
    expect(root.querySelector(".status")?.textContent).toContain(
      "Comfort 20.5° until 22:00, then Eco",
    );

    const holds: ThermostatHoldDetail[] = [];
    const pauses: ThermostatPauseDetail[] = [];
    const opened: string[] = [];
    el.addEventListener("hold", (e) => holds.push((e as CustomEvent<ThermostatHoldDetail>).detail));
    el.addEventListener("pause", (e) =>
      pauses.push((e as CustomEvent<ThermostatPauseDetail>).detail),
    );
    el.addEventListener("open-schedules", (e) =>
      opened.push((e as CustomEvent<{ area: string }>).detail.area),
    );

    must(root.querySelector<HTMLButtonElement>('[data-act="toggle-change"]')).click();
    await el.updateComplete;
    expect(root.querySelector(".editor-panel")?.textContent).toContain("Comfort 20.5°");

    // Pick a temperature via stepper (+0.5 twice from 20.5 -> 21.5) and apply.
    const inc = must(root.querySelector<HTMLButtonElement>('[data-delta="1"]'));
    inc.click();
    inc.click();
    await el.updateComplete;
    must(root.querySelector<HTMLButtonElement>('[data-act="apply-temp"]')).click();
    expect(holds).toEqual([{ value: "21.5" }]);

    // Open again and pick Off.
    await el.updateComplete;
    must(root.querySelector<HTMLButtonElement>('[data-act="toggle-change"]')).click();
    await el.updateComplete;
    must(root.querySelector<HTMLButtonElement>('[data-preset="off"]')).click();
    expect(holds[1]).toEqual({ value: "off" });

    // Pause and open-schedules.
    must(root.querySelector<HTMLButtonElement>('[data-act="pause"]')).click();
    expect(pauses).toEqual([{ is_paused: true }]);
    must(root.querySelector<HTMLButtonElement>('[data-act="open-schedules"]')).click();
    expect(opened).toEqual(["living"]);
  });

  test("renders hold stretch with grip, extend buttons, next change, and Back to schedule", async () => {
    const held = makeSchedule({
      now: {
        kind: "heating",
        area: "living",
        value: "22",
        reason: "by_hand",
        layer: null,
        until: new Date(2026, 11, 26, 17, 0, 0).toISOString(),
        temperature: 22,
      },
      hold: {
        value: "22",
        since: new Date(2026, 11, 26, 14, 0, 0).toISOString(),
        until: new Date(2026, 11, 26, 17, 0, 0).toISOString(),
      },
      problem: "window_open",
    });
    const el = await mountBlock(held);
    const root = must(el.shadowRoot);

    expect(root.querySelector(".problem")?.textContent).toContain("Window is open");
    expect(root.querySelector(".hold-stretch")).not.toBeNull();
    const grip = must(root.querySelector<HTMLElement>(".hold-grip"));

    const holds: ThermostatHoldDetail[] = [];
    const releases = vi.fn();
    el.addEventListener("hold", (e) => holds.push((e as CustomEvent<ThermostatHoldDetail>).detail));
    el.addEventListener("release", releases);

    must(root.querySelector<HTMLButtonElement>('[data-minutes="30"]')).click();
    must(root.querySelector<HTMLButtonElement>('[data-end="next"]')).click();
    grip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));

    must(root.querySelector<HTMLButtonElement>('[data-act="release"]')).click();

    expect(holds[0]).toEqual({ minutes: 30 });
    expect(holds[1]).toEqual({ end: "next" });
    expect(new Date(must(holds[2]?.until)).getHours()).toBe(17);
    expect(new Date(must(holds[2]?.until)).getMinutes()).toBe(15);
    expect(releases).toHaveBeenCalledOnce();
  });

  test("wall variant keeps only status, today's bar, extend, and Back to schedule", async () => {
    const held = makeSchedule({
      hold: {
        value: "22",
        since: new Date(2026, 11, 26, 14, 0, 0).toISOString(),
        until: new Date(2026, 11, 26, 17, 0, 0).toISOString(),
      },
    });
    const el = await mountBlock(held, { variant: "wall", canOpenSchedules: true });
    const root = must(el.shadowRoot);
    expect(root.querySelector(".status")).not.toBeNull();
    expect(root.querySelector(".bar")).not.toBeNull();
    expect(root.querySelector('[data-minutes="30"]')).not.toBeNull();
    expect(root.querySelector('[data-act="release"]')).not.toBeNull();
    expect(root.querySelector("#hold-until")).toBeNull();
    expect(root.querySelector("details.week-details")).toBeNull();
    expect(root.querySelector('[data-act="pause"]')).toBeNull();
    expect(root.querySelector('[data-act="open-schedules"]')).toBeNull();
  });
});
