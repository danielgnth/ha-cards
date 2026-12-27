import type { Connection } from "home-assistant-js-websocket";
import type { Room } from "#shared/domain";
import { completeRoom, type SentRoom } from "./older-room";
import { subscribePersistently, type Unsubscribe } from "./subscription";

type RoomListener = (room: Room | null) => void;

interface SharedRoom {
  readonly listeners: Set<RoomListener>;
  /** `undefined` until Home Assistant answers. */
  latest: Room | null | undefined;
  stop: Unsubscribe;
}

/**
 * Subscribes to each room once, however many want to know about it: the page, and the
 * display it belongs to while another tab is open. Who comes later gets it at once.
 */
export function shareRooms(
  connection: Connection,
): (slug: string, onRoom: RoomListener) => Unsubscribe {
  const rooms = new Map<string, SharedRoom>();

  const subscribe = (slug: string): SharedRoom => {
    const shared: SharedRoom = { listeners: new Set(), latest: undefined, stop: () => undefined };
    rooms.set(slug, shared);
    shared.stop = subscribePersistently<{ room: SentRoom | null }>(
      connection,
      { type: "room_panels/subscribe_room", slug },
      ({ room }) => {
        shared.latest = room && completeRoom(room);
        for (const listener of [...shared.listeners]) listener(shared.latest);
      },
    );
    return shared;
  };

  return (slug, onRoom) => {
    const shared = rooms.get(slug) ?? subscribe(slug);
    // One of its own, so that the same function can be there twice.
    const listener: RoomListener = (room) => onRoom(room);
    shared.listeners.add(listener);
    if (shared.latest !== undefined) onRoom(shared.latest);
    return () => {
      if (!shared.listeners.delete(listener) || shared.listeners.size > 0) return;
      shared.stop();
      rooms.delete(slug);
    };
  };
}
