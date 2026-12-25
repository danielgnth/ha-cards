import {
  type Room,
  type RoomHeating,
  type RoomLayout,
  SECTIONS,
  type Section,
} from "./protocol.generated";

export function heatingEntityIds(heating: RoomHeating): string[] {
  const ids = [heating.climate?.entity, heating.temperature, heating.humidity];
  return ids.filter((id): id is string => Boolean(id));
}

/**
 * Every entity whose state the room renders, and nothing else.
 * This list *is* the server-side filter, so `cover_targets` are left out: they
 * are only ever commanded, never displayed.
 */
export function watchedEntityIds(room: Room): string[] {
  const ids = [
    ...room.scenes.map((scene) => scene.entity),
    ...(room.plan?.lights ?? []).map((light) => light.entity),
    ...room.lighting.flatMap(({ lights }) => lights.map((light) => light.entity)),
    ...room.covers.map((cover) => cover.entity),
    ...room.cover_actions.map((action) => action.entity),
    ...room.actions.map((action) => action.entity),
    ...room.cameras.map((camera) => camera.entity),
    ...room.heating.flatMap(heatingEntityIds),
  ];
  return [...new Set(ids)].sort();
}

const DEFAULT_LAYOUT: RoomLayout = {
  left: ["scenes", "plan", "lights", "actions"],
  right: ["covers", "climate", "status", "cameras"],
};

/** Every section exactly once, also those that did not exist when the layout was saved. */
export function completeLayout(layout: RoomLayout | null | undefined): RoomLayout {
  if (!layout) return DEFAULT_LAYOUT;
  const placed = new Set<Section>();
  const place = (sections: readonly Section[]): Section[] =>
    sections.filter((section) => {
      const isNew = SECTIONS.includes(section) && !placed.has(section);
      placed.add(section);
      return isNew;
    });
  const left = place(layout.left);
  const right = place(layout.right);
  const missing = (column: readonly Section[]): Section[] =>
    column.filter((section) => !placed.has(section));
  return {
    left: [...left, ...missing(DEFAULT_LAYOUT.left)],
    right: [...right, ...missing(DEFAULT_LAYOUT.right)],
  };
}
