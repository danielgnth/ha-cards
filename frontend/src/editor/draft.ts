import type { RoomLayout, Section } from "#domain";
import type {
  DraftItem,
  DraftLighting,
  RoomConfig,
  RoomDraft,
  RoomSuggestion,
} from "./protocol.generated";

export type Side = keyof RoomLayout;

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

const LISTS = ["scenes", "covers"] as const;
export type AreaList = (typeof LISTS)[number];

/** Changes a list, and remembers what was removed from it until it is added again. */
export function withItems(
  config: RoomConfig,
  key: AreaList,
  items: readonly DraftItem[],
): RoomConfig {
  return { ...config, [key]: items, ignored: ignoredAfter(config, config[key], items) };
}

/** The same for the lights, which count as removed once no section has them. */
export function withLighting(config: RoomConfig, lighting: readonly DraftLighting[]): RoomConfig {
  const ignored = ignoredAfter(config, lightsOf(config), lightsOf({ lighting }));
  return { ...config, lighting, ignored };
}

export const lightsOf = ({ lighting = [] }: RoomConfig): readonly DraftItem[] =>
  lighting.flatMap(({ lights = [] }) => lights);

function ignoredAfter(
  { ignored = [] }: RoomConfig,
  before: readonly DraftItem[] = [],
  after: readonly DraftItem[],
): readonly string[] {
  const present = new Set(after.map((item) => item.entity));
  const known = new Set([...ignored, ...before.map((item) => item.entity)]);
  return [...known].filter((entity) => !present.has(entity));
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
function withSuggestedHeating(draft: RoomDraft, suggestion: RoomSuggestion): RoomConfig {
  const [first, ...others] = draft.config.heating ?? [];
  const suggested = suggestion.config.heating?.[0];
  if (!suggested) return {};
  return { heating: [{ ...suggested, ...withoutEmpty(first ?? {}) }, ...others] };
}

function withoutEmpty<T extends object>(config: T): T {
  return Object.fromEntries(
    Object.entries(config).filter(([, value]) => value !== undefined && value !== ""),
  ) as T;
}

/** Moves a section to a position, counted without the section itself. */
export function moveSection(
  layout: RoomLayout,
  section: Section,
  side: Side,
  index: number,
): RoomLayout {
  const without = (column: readonly Section[]): Section[] =>
    column.filter((other) => other !== section);
  const moved = { left: without(layout.left), right: without(layout.right) };
  moved[side].splice(index, 0, section);
  return moved;
}
