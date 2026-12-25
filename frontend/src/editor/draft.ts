import type {
  DraftHeating,
  DraftItem,
  DraftLighting,
  RoomConfig,
  RoomDraft,
  RoomSuggestion,
} from "./protocol.generated";

/** Something to start with, as an empty page does not explain itself. */
export const NEW_PAGE: RoomDraft = {
  slug: null,
  name: "",
  config: {
    is_page: true,
    icon: "mdi:home",
    house_actions: ["lights_off", "covers_close", "covers_open"],
    status: ["batteries", "openings", "updates"],
  },
};

/** Filled in from an area. */
const LISTS = ["scenes", "covers"] as const;
type AreaList = (typeof LISTS)[number];

export const isAreaList = (key: string): key is AreaList =>
  (LISTS as readonly string[]).includes(key);

/** Changes a list, and remembers what was removed from it until it is added again. */
export function withItems(
  config: RoomConfig,
  key: AreaList,
  items: readonly DraftItem[],
): RoomConfig {
  return {
    ...config,
    [key]: items,
    ignored: ignoredAfter(config, idsOf(config[key]), idsOf(items)),
  };
}

/** The same for the lights, which count as removed once no section has them. */
export function withLighting(config: RoomConfig, lighting: readonly DraftLighting[]): RoomConfig {
  const ignored = ignoredAfter(config, idsOf(lightsOf(config)), idsOf(lightsOf({ lighting })));
  return { ...config, lighting, ignored };
}

/** The same for thermostats and sensors. */
export function withHeating(config: RoomConfig, heating: readonly DraftHeating[]): RoomConfig {
  const ignored = ignoredAfter(config, heatingIds(config.heating), heatingIds(heating));
  return { ...config, heating, ignored };
}

const heatingIds = (heating: readonly DraftHeating[] = []): readonly string[] =>
  heating
    .flatMap(({ climate, temperature, humidity }) => [climate, temperature, humidity])
    .filter((id): id is string => Boolean(id));

const idsOf = (items: readonly DraftItem[] = []): readonly string[] =>
  items.map(({ entity }) => entity);

/**
 * Gives a section its lights. One that is new there may have been in another section,
 * which loses it.
 */
export function withLights(
  sections: readonly DraftLighting[],
  index: number,
  lights: readonly DraftItem[],
): readonly DraftLighting[] {
  const all = sections.length > 0 ? sections : [{}];
  const before = new Set(all[index]?.lights?.map(({ entity }) => entity));
  const elsewhere = new Map(lightsOf({ lighting: all }).map((light) => [light.entity, light]));
  const taken = new Set(lights.map(({ entity }) => entity));
  return all.map((section, at) => {
    if (at !== index) {
      const { lights: others = [] } = section;
      return { ...section, lights: others.filter(({ entity }) => !taken.has(entity)) };
    }
    const kept = lights.map((light) =>
      before.has(light.entity) ? light : (elsewhere.get(light.entity) ?? light),
    );
    return { ...section, lights: kept };
  });
}

export const lightsOf = ({ lighting = [] }: RoomConfig): readonly DraftItem[] =>
  lighting.flatMap(({ lights = [] }) => lights);

function ignoredAfter(
  { ignored = [] }: RoomConfig,
  before: readonly string[],
  after: readonly string[],
): readonly string[] {
  const present = new Set(after);
  return [...new Set([...ignored, ...before])].filter((id) => !present.has(id));
}

/** Adds what an area contains, and never changes or removes what is there already. */
export function withSuggestion(draft: RoomDraft, suggestion: RoomSuggestion): RoomDraft {
  const config: RoomConfig = { ...suggestion.config, ...withoutEmpty(draft.config) };
  const lists = LISTS.map((key) => {
    const present = draft.config[key] ?? [];
    // Slower variants for "open all" are not meant to be shown.
    const others = key === "covers" ? draft.config.cover_targets : [];
    const missing = missingItems(draft.config, present, suggestion.config[key], others);
    return [key, [...present, ...missing]];
  });
  return {
    ...draft,
    name: draft.name.trim() || suggestion.name,
    config: {
      ...config,
      ...Object.fromEntries(lists),
      ...withSuggestedLights(draft, suggestion),
      ...withSuggestedHeating(draft, suggestion),
    },
  };
}

function missingItems(
  { ignored = [] }: RoomConfig,
  present: readonly DraftItem[],
  suggested: readonly DraftItem[] = [],
  others: readonly string[] = [],
): readonly DraftItem[] {
  const known = new Set([...ignored, ...others, ...present.map((item) => item.entity)]);
  return suggested.filter((item) => !known.has(item.entity));
}

/** What no section has yet belongs to the first one, until someone moves it. */
function withSuggestedLights(draft: RoomDraft, suggestion: RoomSuggestion): RoomConfig {
  const present = lightsOf(draft.config);
  const missing = missingItems(draft.config, present, lightsOf(suggestion.config));
  if (missing.length === 0) return { lighting: draft.config.lighting ?? [] };
  const [first = {}, ...others] = draft.config.lighting ?? [];
  return { lighting: [{ ...first, lights: [...(first.lights ?? []), ...missing] }, ...others] };
}

/** An area says something about the first section only. */
function withSuggestedHeating({ config }: RoomDraft, suggestion: RoomSuggestion): RoomConfig {
  const { heating = [], ignored = [] } = config;
  const known = new Set([...ignored, ...heatingIds(heating)]);
  const missing = Object.entries(suggestion.config.heating?.[0] ?? {}).filter(
    ([, id]) => !known.has(String(id)),
  );
  if (missing.length === 0) return { heating };
  const [first = {}, ...others] = heating;
  return { heating: [{ ...Object.fromEntries(missing), ...withoutEmpty(first) }, ...others] };
}

function withoutEmpty<T extends object>(config: T): T {
  return Object.fromEntries(
    Object.entries(config).filter(([, value]) => value !== undefined && value !== ""),
  ) as T;
}
