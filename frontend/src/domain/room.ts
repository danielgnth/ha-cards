import type { PlanBlock, Room, RoomEntity, RoomHeating, RoomSection } from "./protocol.generated";
export function heatingEntityIds(heating: RoomHeating): string[] {
  const ids = [heating.climate?.entity, heating.temperature, heating.humidity];
  return ids.filter((id): id is string => Boolean(id));
}

export function planEntityIds({ content: { areas, house }, lights, covers }: PlanBlock): string[] {
  const indoorAreas = new Set(
    house.plans.flatMap((plan) =>
      plan.rooms.filter((room) => !room.is_outdoors).map((room) => room.area),
    ),
  );
  const ids = [
    ...lights.map(id),
    ...covers.map(id),
    house.alarm,
    ...areas.flatMap((area) => [
      area.temperature,
      indoorAreas.has(area.id) ? area.occupancy : null,
      house.areas[area.id]?.heating?.climate,
    ]),
    ...house.openings.map((o) => o.contact),
  ];
  return ids.filter((entity): entity is string => Boolean(entity));
}

const id = (item: RoomEntity) => item.entity;

/** The complete subscription filter. Targets of collective commands need no state. */
export function watchedEntityIds(room: Room): string[] {
  const ids = room.sections.flatMap(sectionIds);
  return [...new Set(ids)].sort();
}
function sectionIds(section: RoomSection): string[] {
  switch (section.kind) {
    case "lights":
      return section.lights.map(id);
    case "covers":
      return [...section.covers, ...section.cover_actions].map(id);
    case "scenes":
      return section.scenes.map(id);
    case "cameras":
      return section.cameras.map(id);
    case "actions":
      return section.actions.map(id);
    case "plan":
      return planEntityIds(section);
    case "climate":
      return heatingEntityIds(section);
    case "status":
      return [];
  }
}
