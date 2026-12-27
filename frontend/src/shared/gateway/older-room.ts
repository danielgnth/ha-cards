import type {
  Column,
  HouseAction,
  PanelNotification,
  Room,
  RoomClimate,
  RoomCover,
  RoomEntity,
  RoomHeating,
  RoomLighting,
  RoomScene,
  RoomSection,
  Section,
  StatusRequest,
} from "#shared/domain";

/** From when a room could have one section only for lights and heating. */
interface SingleSections {
  readonly lights?: readonly RoomEntity[];
  readonly lights_buttons?: boolean;
  readonly lights_collapsed?: boolean;
  readonly climate?: RoomClimate | null;
  readonly climate_target?: boolean;
  readonly temperature?: string | null;
  readonly humidity?: string | null;
}

/** Frontend files can update before the integration restarts. */
export interface LegacyFields extends SingleSections {
  readonly layout?: Readonly<Record<Column, readonly Section[]>> | null;
  readonly scenes?: readonly RoomScene[];
  readonly lighting?: readonly RoomLighting[];
  readonly heating?: readonly RoomHeating[];
  readonly covers?: readonly RoomCover[];
  readonly cover_targets?: readonly string[];
  readonly cover_actions?: readonly RoomEntity[];
  readonly covers_collapsed?: boolean;
  readonly actions?: readonly RoomScene[];
  readonly house_actions?: readonly HouseAction[];
  readonly status?: StatusRequest;
  readonly cameras?: readonly RoomEntity[];
}

export type SentRoom = Omit<Room, "sections" | "tab_names"> & Partial<Room> & LegacyFields;
export function completeRoom(sent: SentRoom): Room {
  if (sent.sections) return { tab_names: true, ...sent, sections: sent.sections };
  const { layout } = sent;
  const sections: RoomSection[] = [];
  const seen = new Set<Section>();
  const place = (column: Column, kinds: readonly Section[]) => {
    for (const kind of kinds) {
      if (seen.has(kind)) continue;
      seen.add(kind);
      append(sections, sent, column, kind);
    }
  };
  place("left", layout?.left ?? []);
  place("right", layout?.right ?? []);
  place("left", ["scenes", "lights", "actions"]);
  place("right", ["covers", "climate", "status", "cameras"]);
  return { tab_names: true, ...sent, sections };
}

export type SentNotification = Omit<PanelNotification, "volume"> & Partial<PanelNotification>;

export const completeNotification = (sent: SentNotification): PanelNotification => ({
  volume: 100,
  ...sent,
});

function singleLighting(sent: SingleSections): readonly RoomLighting[] {
  const { lights = [], lights_buttons = true, lights_collapsed = false } = sent;
  return lights.length > 0 ? [{ name: null, lights, lights_buttons, lights_collapsed }] : [];
}

function singleHeating(sent: SingleSections): readonly RoomHeating[] {
  const { climate = null, climate_target = true, temperature = null, humidity = null } = sent;
  if (!climate && !temperature && !humidity) return [];
  return [{ name: null, climate, climate_target, temperature, humidity }];
}

function append(sections: RoomSection[], sent: SentRoom, column: Column, kind: Section): void {
  const {
    scenes = [],
    covers = [],
    cover_actions = [],
    cover_targets = [],
    covers_collapsed = false,
    actions = [],
    house_actions = [],
    status,
    cameras = [],
  } = sent;
  const base = { column, name: null, id: kind };
  switch (kind) {
    case "lights":
      sections.push(
        ...(sent.lighting ?? singleLighting(sent)).map(
          (value, index): RoomSection => ({ ...base, ...value, kind, id: `${kind}${index}` }),
        ),
      );
      break;
    case "climate":
      sections.push(
        ...(sent.heating ?? singleHeating(sent)).map(
          (value, index): RoomSection => ({ ...base, ...value, kind, id: `${kind}${index}` }),
        ),
      );
      break;
    case "scenes":
      if (scenes.length) sections.push({ ...base, kind, scenes });
      break;
    case "cameras":
      if (cameras.length) sections.push({ ...base, kind, cameras });
      break;
    case "covers":
      if (covers.length || cover_targets.length || cover_actions.length)
        sections.push({
          ...base,
          kind,
          covers,
          cover_targets,
          cover_actions,
          covers_collapsed,
        });
      break;
    case "actions":
      if (actions.length || house_actions.length)
        sections.push({ ...base, kind, actions, house_actions });
      break;
    case "status":
      if (status?.checks.length) sections.push({ ...base, kind, status });
      break;
  }
}
