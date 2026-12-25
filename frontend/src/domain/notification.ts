import type { RoomEntity } from "./room";

/**
 * Something to tell the people in a room, on top of whatever is shown.
 * Keep in sync with `custom_components/room_panels/notifications.py`.
 */
export interface PanelNotification {
  readonly id: string;
  readonly title: string | null;
  readonly message: string;
  /** SVG path. */
  readonly icon: string | null;
  /** Any CSS color. */
  readonly color: string | null;
  /** Shown as a picture, and as a video after a tap. */
  readonly camera: RoomEntity | null;
  /** Speech for the display to play. Only sent while the notification is new. */
  readonly audio: string | null;
}
