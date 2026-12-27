import type { House, PresetChange, PresetTemperatures, ScheduleLayer } from "#shared/domain";

type Temperatures = Readonly<Partial<Record<string, number>>>;

/** What overrides change for one of `targets`, the most specific one first. */
function changesOf(
  layers: readonly ScheduleLayer[],
  targets: readonly (string | null)[],
): Temperatures {
  let result: Temperatures = {};
  for (const { presets = [] } of layers) {
    for (const target of targets) {
      const change = presets.find((row) => row.target === target);
      result = { ...change?.temperatures, ...result };
    }
  }
  return result;
}

/** What presets usually mean to an area, or to all that have nothing of their own. */
export function usualTemperatures(
  house: House,
  known: readonly PresetTemperatures[],
  area: string | null,
): Temperatures {
  const shared = known.find((row) => row.area === null);
  const everywhere = { ...house.presets, ...(shared?.source === "central" && shared.usual) };
  if (area === null) return everywhere;
  const own = known.find((row) => row.area === area);
  if (own?.source === "versatile") return own.usual;
  if (own?.source === "central") return everywhere;
  return { ...everywhere, ...house.areas[area]?.heating?.presets };
}

/**
 * The house with the temperatures written down that presets have while `layers` apply, the upper
 * ones first. Only to show it: what Versatile Thermostat holds is never stored here.
 */
export function pricedHouse(
  house: House,
  known: readonly PresetTemperatures[],
  layers: readonly ScheduleLayer[],
): House {
  const areas = Object.entries(house.areas).map(([area, settings]) => {
    if (!settings?.heating?.climate) return [area, settings];
    const groups = house.groups.filter((group) => group.areas.includes(area)).map(({ id }) => id);
    const presets = {
      ...usualTemperatures(house, known, area),
      ...changesOf(layers, [area, ...groups, null]),
    };
    return [area, { ...settings, heating: { ...settings.heating, presets } }];
  });
  const presets = { ...usualTemperatures(house, known, null), ...changesOf(layers, [null]) };
  return { ...house, presets, areas: Object.fromEntries(areas) };
}

/** Changes a temperature of an override, or takes it back. */
export function withPresetChange(
  layer: ScheduleLayer,
  target: string | null,
  preset: string,
  value: number | undefined,
): ScheduleLayer {
  const rows = layer.presets ?? [];
  const before = rows.find((row) => row.target === target)?.temperatures ?? {};
  const { [preset]: _, ...others } = before;
  const temperatures = (value === undefined ? others : { ...others, [preset]: value }) as Record<
    string,
    number
  >;
  const rest = rows.filter((row) => row.target !== target);
  const next: PresetChange[] =
    Object.keys(temperatures).length > 0 ? [...rest, { target, temperatures }] : rest;
  const { presets: __, ...plain } = layer;
  return next.length > 0 ? { ...plain, presets: next } : plain;
}
