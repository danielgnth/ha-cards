import type {
  PanelNotification,
  Room,
  RoomClimate,
  RoomEntity,
  RoomHeating,
  RoomLighting,
} from "#domain";

/** What an integration that was not restarted since an update does not send yet. */
const NEW_FIELDS = {
  actions: [],
  cameras: [],
  cover_actions: [],
  covers_collapsed: false,
  house_actions: [],
  status: { checks: [], battery_below: 0, ignored: [] },
  plan: null,
  tab_names: true,
} satisfies Partial<Room>;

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

export type SentRoom = Omit<Room, keyof typeof NEW_FIELDS | "heating" | "lighting"> &
  Partial<Room> &
  SingleSections;

export const completeRoom = (sent: SentRoom): Room => ({
  ...NEW_FIELDS,
  lighting: singleLighting(sent),
  heating: singleHeating(sent),
  ...sent,
});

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
