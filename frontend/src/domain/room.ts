/**
 * The room as sent by the `room_panels/subscribe_room` command.
 * Keep in sync with `custom_components/room_panels/payload.py`.
 */
export interface RoomEntity {
  readonly entity: string;
  /** Configured name. `null` falls back to the entity's friendly name. */
  readonly name: string | null;
  /** SVG path, resolved by the integration so no icon set ships to the display. */
  readonly icon: string | null;
}

export interface RoomScene extends RoomEntity {
  /** Any CSS color. */
  readonly color: string | null;
}

export interface RoomClimate {
  readonly entity: string;
  /** Presets to offer, in order. Empty means everything the thermostat supports. */
  readonly presets: readonly string[];
}

/** Another room that can be opened from this one. */
export interface RoomLink {
  readonly slug: string;
  readonly name: string;
  readonly icon: string | null;
}

export interface Room {
  readonly slug: string;
  readonly name: string;
  readonly language: string;
  readonly temperature_unit: string;
  /** Changes whenever the served frontend changes. */
  readonly build: string;
  readonly scenes: readonly RoomScene[];
  readonly lights: readonly RoomEntity[];
  readonly covers: readonly RoomEntity[];
  /** Covers driven by "open all" / "close all". */
  readonly cover_targets: readonly string[];
  readonly climate: RoomClimate | null;
  readonly temperature: string | null;
  readonly humidity: string | null;
  /** Shown as tabs. */
  readonly links: readonly RoomLink[];
}

/**
 * Every entity whose state the room renders, and nothing else.
 * This list *is* the server-side filter, so `cover_targets` are left out: they
 * are only ever commanded, never displayed.
 */
export function watchedEntityIds(room: Room): string[] {
  const ids = [
    ...room.scenes.map((scene) => scene.entity),
    ...room.lights.map((light) => light.entity),
    ...room.covers.map((cover) => cover.entity),
    room.climate?.entity,
    room.temperature,
    room.humidity,
  ];
  return [...new Set(ids.filter((id): id is string => Boolean(id)))].sort();
}
