import type { EntityState, PlanLight, PlanShape, Room, RoomHeating, RoomLighting } from "#domain";
import { localizerFor } from "#i18n";
import { EntityStore, type House, type RoomActions, type RoomSession } from "#session";

export const entity = (state: string, attributes: Record<string, unknown> = {}): EntityState => ({
  state,
  attributes,
  changedAt: 0,
});

export const room = (overrides: Partial<Room> = {}): Room => ({
  slug: "living_room",
  name: "Living room",
  language: "en",
  temperature_unit: "°C",
  time_zone: "Europe/Berlin",
  build: "1",
  clock: false,
  layout: null,
  section_spacing: 12,
  top_spacing: 4,
  popup_spacing: 24,
  button_size: 32,
  tab_size: 36,
  scenes: [],
  plan: null,
  lighting: [],
  covers: [],
  cover_targets: [],
  cover_actions: [],
  covers_collapsed: false,
  heating: [],
  actions: [],
  house_actions: [],
  status: { checks: [], battery_below: 20, ignored: [] },
  cameras: [],
  links: [],
  tab_names: true,
  ...overrides,
});

export const lighting = (overrides: Partial<RoomLighting> = {}): RoomLighting => ({
  name: null,
  lights: [],
  lights_buttons: true,
  lights_collapsed: false,
  ...overrides,
});

export const planShape = (overrides: Partial<PlanShape> = {}): PlanShape => ({
  kind: "room",
  name: null,
  icon: null,
  action: null,
  x: 0,
  y: 0,
  width: 24,
  height: 19,
  ...overrides,
});

export const planLight = (overrides: Partial<PlanLight> = {}): PlanLight => ({
  entity: "light.a",
  name: null,
  icon: null,
  x: 12,
  y: 10,
  shape: "around",
  reach: 5,
  angle: 60,
  direction: 0,
  ...overrides,
});

export const heating = (overrides: Partial<RoomHeating> = {}): RoomHeating => ({
  name: null,
  climate: null,
  climate_target: true,
  temperature: null,
  humidity: null,
  ...overrides,
});

export function session(
  overrides: Partial<Room>,
  states: Record<string, EntityState> = {},
  actions: Partial<RoomActions> = {},
  house: Partial<House> = {},
): RoomSession & { readonly entities: EntityStore } {
  const entities = new EntityStore();
  entities.replace(new Map(Object.entries(states)));
  return {
    room: room(overrides),
    entities,
    actions: actions as RoomActions,
    house: house as House,
    localize: localizerFor("en"),
  };
}

type Listener = () => void;

/** Stands in for the connection of `home-assistant-js-websocket`. */
export class FakeConnection {
  connected = true;
  readonly subscriptions: {
    readonly message: Record<string, unknown>;
    readonly emit: (event: unknown) => void;
    active: boolean;
  }[] = [];
  rejectNext = 0;
  ping = async (): Promise<void> => undefined;
  reconnect = (): void => undefined;
  private readonly listeners = new Map<string, Set<Listener>>();

  async subscribeMessage(
    emit: (event: unknown) => void,
    message: Record<string, unknown>,
  ): Promise<() => Promise<void>> {
    if (this.rejectNext > 0) {
      this.rejectNext--;
      throw { code: "unknown_command" };
    }
    const subscription = { message, emit, active: true };
    this.subscriptions.push(subscription);
    return async () => {
      subscription.active = false;
    };
  }

  addEventListener(type: string, listener: Listener): void {
    const listeners = this.listeners.get(type) ?? new Set();
    this.listeners.set(type, listeners.add(listener));
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  fire(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }
}
