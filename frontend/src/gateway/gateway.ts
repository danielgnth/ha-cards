import { type Connection, callService } from "home-assistant-js-websocket";
import type { EntityChanges, EntityState, EntityStates, Room } from "#domain";
import { decodeEntitiesEvent, type EntitiesEvent } from "./entity-events";
import { subscribePersistently, type Unsubscribe } from "./subscription";

export interface EntityWatcher {
  /** Full state after connecting or reconnecting. */
  onSnapshot(states: EntityStates): void;
  onChanges(changes: EntityChanges): void;
}

export interface RoomSummary {
  readonly slug: string;
  readonly name: string;
}

/** The only door to Home Assistant. Nothing else in the app talks to it. */
export interface HomeAssistantGateway {
  listRooms(): Promise<readonly RoomSummary[]>;
  /** `null` means the room is not configured (yet). */
  watchRoom(slug: string, onRoom: (room: Room | null) => void): Unsubscribe;
  watchEntities(entityIds: readonly string[], watcher: EntityWatcher): Unsubscribe;
  watchConnection(onChange: (connected: boolean) => void): Unsubscribe;
  callService(
    domain: string,
    service: string,
    entityIds: readonly string[],
    data?: Record<string, unknown>,
  ): Promise<void>;
}

/** What an integration that was not restarted since an update does not send yet. */
const NEW_FIELDS = {
  climate_target: true,
  cover_actions: [],
  covers_collapsed: false,
  lights_buttons: true,
  lights_collapsed: false,
  tab_names: true,
} satisfies Partial<Room>;

export function createGateway(connection: Connection): HomeAssistantGateway {
  return {
    listRooms: () =>
      connection.sendMessagePromise<RoomSummary[]>({ type: "room_panels/list_rooms" }),

    watchRoom: (slug, onRoom) =>
      subscribePersistently<{ room: Room | null }>(
        connection,
        { type: "room_panels/subscribe_room", slug },
        ({ room }) => onRoom(room && { ...NEW_FIELDS, ...room }),
      ),

    watchEntities: (entityIds, watcher) => {
      if (entityIds.length === 0) {
        // Home Assistant treats an empty filter as "everything".
        watcher.onSnapshot(new Map());
        return () => undefined;
      }
      const known = new Map<string, EntityState>();
      return subscribePersistently<EntitiesEvent>(
        connection,
        { type: "subscribe_entities", entity_ids: entityIds },
        (event, isFirst) => {
          if (isFirst) known.clear();
          const changes = decodeEntitiesEvent(event, known);
          for (const [id, state] of changes) {
            if (state) known.set(id, state);
            else known.delete(id);
          }
          if (isFirst) watcher.onSnapshot(new Map(known));
          else if (changes.size > 0) watcher.onChanges(changes);
        },
      );
    },

    watchConnection: (onChange) => {
      const onReady = (): void => onChange(true);
      const onDisconnected = (): void => onChange(false);
      connection.addEventListener("ready", onReady);
      connection.addEventListener("disconnected", onDisconnected);
      onChange(connection.connected);
      return () => {
        connection.removeEventListener("ready", onReady);
        connection.removeEventListener("disconnected", onDisconnected);
      };
    },

    callService: async (domain, service, entityIds, data) => {
      await callService(connection, domain, service, data, { entity_id: [...entityIds] });
    },
  };
}
