import { type Connection, callService } from "home-assistant-js-websocket";
import type {
  EntityChanges,
  EntityState,
  EntityStates,
  HouseStatus,
  PanelNotification,
  Room,
  RoomSummary,
  ThermostatSchedule,
} from "#shared/domain";
import type { House, StreamMessage } from "#shared/session";
import { decodeEntitiesEvent, type EntitiesEvent } from "./entity-events";
import { completeNotification, type SentNotification } from "./older-room";
import { shareRooms } from "./shared-rooms";
import { subscribePersistently, type Unsubscribe } from "./subscription";

export interface EntityWatcher {
  /** Full state after connecting or reconnecting. */
  onSnapshot(states: EntityStates): void;
  onChanges(changes: EntityChanges): void;
}

/** The only door to Home Assistant. Nothing else in the app talks to it. */
export interface HomeAssistantGateway extends House {
  listRooms(): Promise<readonly RoomSummary[]>;
  /** `null` means the room is not configured (yet). */
  watchRoom(slug: string, onRoom: (room: Room | null) => void): Unsubscribe;
  watchEntities(entityIds: readonly string[], watcher: EntityWatcher): Unsubscribe;
  /** What to show on top of a room, now and whenever that changes. The newest comes first. */
  watchNotifications(
    slug: string,
    onNotifications: (notifications: readonly PanelNotification[]) => void,
  ): Unsubscribe;
  /** Only hides it in this room. */
  dismissNotification(slug: string, id: string): void;
  watchConnection(onChange: (connected: boolean) => void): Unsubscribe;
  callService(
    domain: string,
    service: string,
    entityIds: readonly string[],
    data?: Record<string, unknown>,
  ): Promise<void>;
}

export function createGateway(connection: Connection): HomeAssistantGateway {
  return {
    listRooms: () =>
      connection.sendMessagePromise<RoomSummary[]>({ type: "room_panels/list_rooms" }),

    watchRoom: shareRooms(connection),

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

    watchNotifications: (slug, onNotifications) =>
      subscribePersistently<{ notifications: readonly SentNotification[] }>(
        connection,
        { type: "room_panels/subscribe_notifications", slug },
        ({ notifications }) => onNotifications(notifications.map(completeNotification)),
      ),

    dismissNotification: (slug, notification) => {
      connection
        .sendMessagePromise({ type: "room_panels/dismiss_notification", slug, notification })
        .catch(() => undefined);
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

    watchStatus: ({ checks, battery_below, ignored }, onStatus) =>
      subscribePersistently<{ status: HouseStatus }>(
        connection,
        { type: "room_panels/subscribe_status", checks, battery_below, ignored },
        ({ status }) => onStatus(status),
      ),

    streamConfig: (entity_id) =>
      connection.sendMessagePromise({ type: "camera/webrtc/get_client_config", entity_id }),

    offerStream: (entity_id, offer, onMessage) => {
      let isOver = false;
      const receive = (message: StreamMessage): void => {
        if (!isOver) onMessage(message);
      };
      const end = connection.subscribeMessage<StreamMessage>(
        receive,
        { type: "camera/webrtc/offer", entity_id, offer },
        // The other side forgets about it, so it has to be asked for again.
        { resubscribe: false },
      );
      end.catch(() => receive({ type: "error", message: "refused" }));
      return () => {
        isOver = true;
        end.then((unsubscribe) => unsubscribe()).catch(() => undefined);
      };
    },

    sendCandidate: (entity_id, session_id, candidate) => {
      connection
        .sendMessagePromise({ type: "camera/webrtc/candidate", entity_id, session_id, candidate })
        .catch(() => undefined);
    },

    watchThermostatSchedule: (entity_id, onSchedule) => {
      let isOver = false;
      const end = connection.subscribeMessage<ThermostatSchedule | null>(
        (schedule) => {
          if (!isOver) onSchedule(schedule ?? null);
        },
        { type: "room_panels/areas/thermostat/subscribe", entity_id },
        { resubscribe: true },
      );
      end.catch(() => {
        if (!isOver) onSchedule(null);
      });
      return () => {
        isOver = true;
        end.then((unsubscribe) => unsubscribe()).catch(() => undefined);
      };
    },

    holdThermostat: async (entity_id, hold) => {
      try {
        await connection.sendMessagePromise({
          type: "room_panels/areas/thermostat/hold",
          entity_id,
          ...hold,
        });
        return true;
      } catch {
        return false;
      }
    },

    releaseThermostat: async (entity_id) => {
      try {
        await connection.sendMessagePromise({
          type: "room_panels/areas/thermostat/release",
          entity_id,
        });
        return true;
      } catch {
        return false;
      }
    },

    callService: async (domain, service, entityIds, data) => {
      await callService(connection, domain, service, data, { entity_id: [...entityIds] });
    },
  };
}
