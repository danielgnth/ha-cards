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

export const presetSourceOf = (
  known: readonly PresetTemperatures[],
  area: string | null,
): PresetTemperatures["source"] => known.find((row) => row.area === area)?.source ?? "house";

/** What is set for this area itself, and what applies as long as nothing is. */
export function usualPreset(
  house: House,
  known: readonly PresetTemperatures[],
  area: string | null,
  preset: string,
): { readonly own: number | undefined; readonly inherited: number | undefined } {
  const usual = usualTemperatures(house, known, area)[preset];
  if (area === null || presetSourceOf(known, area) === "versatile")
    return { own: usual, inherited: undefined };
  return {
    own: house.areas[area]?.heating?.presets?.[preset],
    inherited: usualTemperatures(house, known, null)[preset],
  };
}

/** The number that Versatile Thermostat holds, which is only ever changed there. */
export const heldPreset = (
  known: readonly PresetTemperatures[],
  area: string | null,
  preset: string,
): number | undefined =>
  known.find((row) => row.area === area && ["versatile", "central"].includes(row.source))?.usual[
    preset
  ];

export interface PresetOverrideInfo {
  readonly layer: ScheduleLayer;
  readonly temperature: number;
}

/** What a single override layer changes for `areaId` (area > groups > all areas). */
export function layerPresetChangesForArea(
  house: House,
  layer: ScheduleLayer,
  areaId: string,
): Readonly<Partial<Record<string, number>>> {
  const rows = layer.presets ?? [];
  if (rows.length === 0) return {};
  const groups = house.groups.filter((group) => group.areas.includes(areaId)).map(({ id }) => id);
  const targets: readonly (string | null)[] = [areaId, ...groups, null];
  let result: Temperatures = {};
  for (const target of targets) {
    const change = rows.find((row) => row.target === target);
    if (change) result = { ...change.temperatures, ...result };
  }
  return result;
}

/** Which active override sets `preset` for `areaId`, if any (upper layer wins). */
export function activePresetOverride(
  house: House,
  activeLayerIds: readonly string[],
  areaId: string,
  preset: string,
): PresetOverrideInfo | undefined {
  const active = new Set(activeLayerIds);
  for (const layer of house.schedules) {
    if (layer.condition === null || !active.has(layer.id)) continue;
    const temperature = layerPresetChangesForArea(house, layer, areaId)[preset];
    if (temperature !== undefined) return { layer, temperature };
  }
  return undefined;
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
