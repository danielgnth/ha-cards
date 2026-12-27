import type { PlanBlock, Room, RoomEntity, RoomHeating, RoomSection } from "./protocol.generated";

export function heatingEntityIds(heating: RoomHeating): string[] {
  const ids = [heating.climate?.entity, heating.temperature, heating.humidity];
  return ids.filter((id): id is string => Boolean(id));
}

function collectItemEntities(
  items: PlanBlock["content"]["house"]["plans"][number]["items"],
): string[] {
  const out: string[] = [];
  for (const item of items ?? []) {
    if (item.entity && item.kind !== "light") out.push(item.entity);
    for (const target of item.targets ?? []) {
      if (target.x) out.push(target.x);
      if (target.y) out.push(target.y);
    }
  }
  return out;
}

function collectPlanEntityIds(house: PlanBlock["content"]["house"]): {
  readonly indoorAreas: Set<string>;
  readonly itemEntities: string[];
} {
  const indoorAreas = new Set<string>();
  const itemEntities: string[] = [];
  for (const plan of house.plans) {
    for (const room of plan.rooms ?? []) {
      if (room.kind === "room" && room.area) indoorAreas.add(room.area);
    }
    itemEntities.push(...collectItemEntities(plan.items));
  }
  return { indoorAreas, itemEntities };
}

export function planEntityIds({ content: { areas, house }, lights, covers }: PlanBlock): string[] {
  const { indoorAreas, itemEntities } = collectPlanEntityIds(house);
  const ids = [
    ...lights.map(id),
    ...covers.map(id),
    ...itemEntities,
    house.alarm,
    ...(house.trackers ?? []).map((t) => t.entity),
    ...areas.flatMap((area) => {
      const isIndoor = indoorAreas.has(area.id);
      return [
        area.temperature,
        isIndoor ? area.occupancy : null,
        house.areas[area.id]?.heating?.climate,
        ...(isIndoor ? (house.areas[area.id]?.presence?.sensors ?? []) : []),
      ];
    }),
    ...house.openings.flatMap((o) => [o.contact, o.second_contact]),
  ];
  return ids.filter((entity): entity is string => Boolean(entity));
}

const id = (item: RoomEntity) => item.entity;

/** The room without what a display of this width leaves out. */
export function roomFor(room: Room, isWide: boolean): Room {
  const other = isWide ? "narrow" : "wide";
  if (!room.sections.some(({ only }) => only === other)) return room;
  return { ...room, sections: room.sections.filter(({ only }) => only !== other) };
}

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
