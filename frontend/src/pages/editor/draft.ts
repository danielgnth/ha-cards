import type {
  DraftItem,
  DraftSection,
  RoomDraft,
  RoomSuggestion,
  Sources,
} from "./protocol.generated";

export const NEW_PAGE: RoomDraft = {
  slug: null,
  name: "",
  config: {
    is_page: true,
    icon: "mdi:home",
    sections: [
      {
        kind: "actions",
        column: "left",
        id: "actions",
        house_actions: ["lights_off", "covers_close", "covers_open"],
      },
      {
        kind: "status",
        column: "right",
        id: "status",
        status: ["batteries", "openings", "updates"],
      },
    ],
  },
};

export function withSuggestion(
  draft: RoomDraft,
  suggestion: RoomSuggestion,
  previous?: RoomSuggestion,
): RoomDraft {
  const { config, name } = draft;
  const keepSections = config.sections && config.sections !== previous?.config.sections;
  return {
    ...draft,
    name: name.trim() && name !== previous?.name ? name : suggestion.name,
    config: {
      ...suggestion.config,
      ...config,
      ...(!keepSections && suggestion.config.sections && { sections: suggestion.config.sections }),
      ...(config.icon === previous?.config.icon &&
        suggestion.config.icon && { icon: suggestion.config.icon }),
    },
  };
}

/** Whether nothing has been chosen for a section yet. */
export const isNewSection = (section: DraftSection): boolean =>
  Object.entries(section).every(
    ([key, value]) =>
      ["id", "kind", "column"].includes(key) || value === undefined || value.length === 0,
  );

/** Where the content of a section comes from: its areas, or the part of a plan. */
export function originOf(
  { areas = [], building, items, outdoors, plan, kind }: DraftSection,
  sources: Sources,
  texts: { readonly outdoors: string; readonly own_choice: string },
): string {
  const names = areas.map((id) => sources.areas.find((area) => area.id === id)?.name ?? id);
  if (kind !== "plan")
    return names.join(", ") || (items?.length && kind !== "actions" ? texts.own_choice : "");
  const source = sources.plans.find(({ id }) => id === plan);
  const house = source?.buildings.find(({ id }) => id === building)?.name;
  return [source?.name, house ?? (outdoors ? texts.outdoors : names.join(", "))]
    .filter(Boolean)
    .join(" · ");
}

export function inherited(section: DraftSection, sources: Sources): DraftItem[] {
  const rows = new Map<string, DraftItem>();
  for (const id of section.areas ?? []) {
    for (const item of sources.areas.find((a) => a.id === id)?.items[section.kind] ?? []) {
      if (!rows.has(item.entity)) rows.set(item.entity, item);
    }
  }
  return [...rows.values()];
}

export function shown(section: DraftSection, sources: Sources): DraftItem[] {
  return shownWithArea(section, inherited(section, sources));
}

/** Keep untouched area items live when a neighbour is hidden. */
export function editItems(
  section: DraftSection,
  items: readonly DraftItem[],
  sources: Sources,
): DraftSection {
  const area = inherited(section, sources);
  const present = new Set(items.map((i) => i.entity));
  const hidden = [...new Set([...(section.hidden ?? []), ...area.map((i) => i.entity)])].filter(
    (id) => !present.has(id),
  );
  const remaining = area.filter((i) => present.has(i.entity));
  let end = items.length;
  while (end > 0 && items[end - 1] === remaining[remaining.length - 1]) {
    remaining.pop();
    end--;
  }
  return { ...section, items: items.slice(0, end), hidden };
}

function shownWithArea(section: DraftSection, area: DraftItem[]): DraftItem[] {
  const own = section.items ?? [];
  const placed = new Set([...own.map((i) => i.entity), ...(section.hidden ?? [])]);
  return [...own, ...area.filter((i) => !placed.has(i.entity))];
}
