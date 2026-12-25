import type { EntityState } from "./entity";
import type { RoomScene } from "./protocol.generated";

/**
 * The scene that was activated last, by whatever means. A scene's state is the
 * time of its last activation, which Home Assistant keeps across restarts.
 * `undefined` when none was ever activated.
 */
export function activeSceneId(
  scenes: readonly RoomScene[],
  read: (entityId: string) => EntityState | undefined,
): string | undefined {
  let latest: { entity: string; time: number } | undefined;
  for (const { entity } of scenes) {
    const time = Date.parse(read(entity)?.state ?? "");
    if (!Number.isNaN(time) && (!latest || time > latest.time)) latest = { entity, time };
  }
  return latest?.entity;
}
