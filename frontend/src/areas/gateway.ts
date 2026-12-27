import type {
  AreaSettings,
  House,
  HouseSnapshot,
  ScheduleDay,
  ScheduleImport,
  ScheduleKind,
  ScheduleState,
} from "#domain";
import type { HassConnection } from "./hass";

export interface AreaRegistryUpdate {
  readonly temperature_entity_id?: string | null;
  readonly humidity_entity_id?: string | null;
  readonly occupancy_entity_id?: string | null;
}

/** What the Better Areas page needs from Home Assistant and the integration. */
export interface HouseGateway {
  subscribe(onSnapshot: (snapshot: HouseSnapshot) => void): Promise<() => void>;
  save(house: House, revision: number): Promise<{ readonly revision: number }>;
  suggest(area: string): Promise<AreaSettings>;
  draft(): Promise<House>;
  updateArea(areaId: string, changes: AreaRegistryUpdate): Promise<void>;
  setEntityArea(entityId: string, areaId: string | null): Promise<void>;
  toggleLight(entityId: string): Promise<void>;
  setCoverPosition(entityId: string, position: number): Promise<void>;
  subscribeSchedules?(onState: (state: ScheduleState) => void): Promise<() => void>;
  /** What an unsaved house would do. Its conditions decide unless layers are given. */
  previewSchedules?(
    house: House,
    day: string,
    layers?: readonly string[],
  ): Promise<readonly ScheduleDay[]>;
  resumeSchedule?(kind: ScheduleKind, area: string): Promise<void>;
  importSchedules?(): Promise<ScheduleImport>;
}

export function createHouseGateway(connection: HassConnection): HouseGateway {
  return {
    async subscribe(onSnapshot) {
      const unsubscribe = await connection.subscribeMessage<HouseSnapshot>(onSnapshot, {
        type: "room_panels/areas/subscribe",
      });
      return () => {
        void unsubscribe();
      };
    },
    save: (house, revision) =>
      connection.sendMessagePromise<{ readonly revision: number }>({
        type: "room_panels/areas/save",
        house,
        revision,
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
    importSchedules: () =>
      connection.sendMessagePromise<ScheduleImport>({
        type: "room_panels/areas/schedules/import",
      }),
  };
}

/** The reason Home Assistant gave for refusing a command. */
export function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "unknown";
}
