import type { Room } from "#shared/domain";
import type { HomeAssistantGateway } from "#shared/gateway";

/** Slug the integration gives to the room in the preview. Others cannot contain a space. */
export const PREVIEW_SLUG = "room preview";

export interface PreviewGateway extends HomeAssistantGateway {
  /** Replaces the room that is being edited. */
  show(room: Room): void;
}

/**
 * Lets the real page show a room that exists only in the editor. Everything else,
 * such as states, actions and rooms behind tabs, is real.
 */
export function createPreviewGateway(gateway: HomeAssistantGateway): PreviewGateway {
  const listeners = new Set<(room: Room) => void>();
  let current: Room | undefined;
  return {
    ...gateway,
    show: (room) => {
      current = room;
      for (const listener of listeners) listener(room);
    },
    // They belong to real displays.
    watchNotifications: () => () => undefined,
    watchRoom: (slug, onRoom) => {
      if (slug !== PREVIEW_SLUG) return gateway.watchRoom(slug, onRoom);
      listeners.add(onRoom);
      if (current) onRoom(current);
      return () => {
        listeners.delete(onRoom);
      };
    },
  };
}
