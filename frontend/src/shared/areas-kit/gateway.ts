import type {
  AreaSettings,
  House,
  HouseSnapshot,
  PlanReading,
  RoomSummary,
  ScheduleDay,
  ScheduleImport,
  ScheduleKind,
  ScheduleState,
  Screen,
  Surroundings,
  Survey,
  ThermostatHoldDetail,
} from "#shared/domain";
import type { HassConnection } from "./hass";

export type TemperatureHistoryRaw = Readonly<Record<string, readonly unknown[]>>;

export interface AreaRegistryUpdate {
  readonly temperature_entity_id?: string | null;
  readonly humidity_entity_id?: string | null;
  readonly occupancy_entity_id?: string | null;
}

/** What the Better Areas page needs from Home Assistant and the integration. */
export interface HouseGateway {
  subscribe(onSnapshot: (snapshot: HouseSnapshot) => void): Promise<() => void>;
  /** Stores both or neither. `surroundings` is left out if it has not changed. */
  save(
    house: House,
    revision: number,
    surroundings?: Surroundings | null,
  ): Promise<{ readonly revision: number; readonly surroundings?: number }>;
  suggest(area: string): Promise<AreaSettings>;
  draft(): Promise<House>;
  updateArea(areaId: string, changes: AreaRegistryUpdate): Promise<void>;
  setEntityArea(entityId: string, areaId: string | null): Promise<void>;
  toggleLight(entityId: string): Promise<void>;
  setCoverPosition(entityId: string, position: number): Promise<void>;
  subscribeSchedules?(onState: (state: ScheduleState) => void): Promise<() => void>;
  /** Switches a saved manual override on or off immediately, without saving the house. */
  activateSchedule?(layer: string, enabled: boolean): Promise<void>;
  /** What an unsaved house would do. Its conditions decide unless layers are given. */
  previewSchedules?(
    house: House,
    day: string,
    layers?: readonly string[],
  ): Promise<readonly ScheduleDay[]>;
  resumeSchedule?(kind: ScheduleKind, area: string): Promise<void>;
  /** What Chauffage would bring, for an unsaved house if one is given. */
  importSchedules?(house?: House): Promise<ScheduleImport>;
  /** Changes a number that Versatile Thermostat holds, for an area or centrally. */
  setPresetTemperature?(area: string | null, preset: string, temperature: number): Promise<void>;
  holdThermostat?(entityId: string, hold: ThermostatHoldDetail): Promise<void>;
  releaseThermostat?(entityId: string): Promise<void>;
  pauseThermostat?(entityId: string, isPaused: boolean): Promise<void>;
  /** Stores a picture in Home Assistant, and returns its id. */
  uploadPicture?(picture: Blob): Promise<string>;
  /** Lets an AI of Home Assistant read a floor plan that has been uploaded. */
  readPlan?(image: string, reader: string): Promise<PlanReading>;
  /** Asks maps about a place, which tells their owners where it is. */
  surveyPlace?(latitude: number, longitude: number): Promise<Survey>;
  surroundings?(): Promise<Surroundings | null>;
  /** What displays on the walls can show. */
  panels?(): Promise<readonly RoomSummary[]>;
  /** The displays that can be linked to them. */
  screens?(): Promise<readonly Screen[]>;
  pressButton?(entityId: string): Promise<void>;
  fetchTemperatureHistory?(
    entityIds: readonly string[],
    startIso: string,
    endIso: string,
  ): Promise<TemperatureHistoryRaw>;
}

export function createHouseGateway(
  connection: HassConnection,
  fetchWithAuth?: (path: string, init: RequestInit) => Promise<Response> | undefined,
): HouseGateway {
  return {
    async subscribe(onSnapshot) {
      const unsubscribe = await connection.subscribeMessage<HouseSnapshot>(onSnapshot, {
        type: "room_panels/areas/subscribe",
      });
      return () => {
        void unsubscribe();
      };
    },
    save: (house, revision, surroundings) =>
      connection.sendMessagePromise<{ readonly revision: number; readonly surroundings: number }>({
        type: "room_panels/areas/save",
        house,
        revision,
        ...(surroundings !== undefined && { surroundings }),
      }),
    suggest: (area) =>
      connection.sendMessagePromise<AreaSettings>({
        type: "room_panels/areas/suggest",
        area,
      }),
    draft: () =>
      connection.sendMessagePromise<House>({
        type: "room_panels/areas/draft",
      }),
    updateArea: async (areaId, changes) => {
      await connection.sendMessagePromise({
        type: "config/area_registry/update",
        area_id: areaId,
        ...changes,
      });
    },
    setEntityArea: async (entityId, areaId) => {
      await connection.sendMessagePromise({
        type: "config/entity_registry/update",
        entity_id: entityId,
        area_id: areaId,
      });
    },
    toggleLight: async (entityId) => {
      await connection.sendMessagePromise({
        type: "call_service",
        domain: "homeassistant",
        service: "toggle",
        target: { entity_id: entityId },
      });
    },
    setCoverPosition: async (entityId, position) => {
      await connection.sendMessagePromise({
        type: "call_service",
        domain: "cover",
        service: "set_cover_position",
        service_data: { position },
        target: { entity_id: entityId },
      });
    },
    async subscribeSchedules(onState) {
      const unsubscribe = await connection.subscribeMessage<ScheduleState>(onState, {
        type: "room_panels/areas/schedules/subscribe",
      });
      return () => {
        void unsubscribe();
      };
    },
    activateSchedule: async (layer, enabled) => {
      await connection.sendMessagePromise({
        type: "room_panels/areas/schedules/activate",
        layer,
        enabled,
      });
    },
    setPresetTemperature: async (area, preset, temperature) => {
      await connection.sendMessagePromise({
        type: "room_panels/areas/presets/set",
        area,
        preset,
        temperature,
      });
    },
    previewSchedules: (house, day, layers) =>
      connection.sendMessagePromise<readonly ScheduleDay[]>({
        type: "room_panels/areas/schedules/preview",
        house,
        day,
        ...(layers && { layers }),
      }),
    resumeSchedule: async (kind, area) => {
      await connection.sendMessagePromise({
        type: "room_panels/areas/schedules/resume",
        kind,
        area,
      });
    },
    importSchedules: (house) =>
      connection.sendMessagePromise<ScheduleImport>({
        type: "room_panels/areas/schedules/import",
        ...(house && { house }),
      }),
    holdThermostat: async (entityId, hold) => {
      await connection.sendMessagePromise({
        type: "room_panels/areas/thermostat/hold",
        entity_id: entityId,
        ...hold,
      });
    },
    releaseThermostat: async (entityId) => {
      await connection.sendMessagePromise({
        type: "room_panels/areas/thermostat/release",
        entity_id: entityId,
      });
    },
    pauseThermostat: async (entityId, isPaused) => {
      await connection.sendMessagePromise({
        type: "room_panels/areas/thermostat/pause",
        entity_id: entityId,
        is_paused: isPaused,
      });
    },
    uploadPicture: async (picture) => {
      const body = new FormData();
      body.append("file", picture, "floor-plan.jpg");
      const answer = await fetchWithAuth?.("/api/image/upload", { method: "POST", body });
      if (!answer?.ok) throw new Error("The picture was not stored");
      const { id } = (await answer.json()) as { readonly id: string };
      return id;
    },
    readPlan: (image, reader) =>
      connection.sendMessagePromise<PlanReading>({
        type: "room_panels/areas/plan/read",
        image,
        entity_id: reader,
      }),
    surveyPlace: (latitude, longitude) =>
      connection.sendMessagePromise<Survey>({
        type: "room_panels/areas/survey",
        latitude,
        longitude,
      }),
    surroundings: () =>
      connection.sendMessagePromise<Surroundings | null>({
        type: "room_panels/areas/surroundings",
      }),
    screens: () =>
      connection.sendMessagePromise<readonly Screen[]>({ type: "room_panels/screens" }),
    pressButton: async (entityId) => {
      await connection.sendMessagePromise({
        type: "call_service",
        domain: "button",
        service: "press",
        target: { entity_id: entityId },
      });
    },
    panels: () =>
      connection.sendMessagePromise<readonly RoomSummary[]>({ type: "room_panels/list_rooms" }),
    fetchTemperatureHistory: (entityIds, startIso, endIso) =>
      connection.sendMessagePromise<TemperatureHistoryRaw>({
        type: "history/history_during_period",
        start_time: startIso,
        end_time: endIso,
        entity_ids: [...entityIds],
        minimal_response: false,
        no_attributes: false,
        significant_changes_only: false,
      }),
  };
}

/** The reason Home Assistant gave for refusing a command. */
export function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "unknown";
}
