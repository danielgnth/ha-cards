import type { CoverCommand, HueSaturation, Room } from "#domain";
import type { Localizer } from "#i18n";
import type { EntityReader } from "./entity-store";

/** Everything a room can do. Resolves to `false` when Home Assistant refused. */
export interface RoomActions {
  /** Activates a scene, runs a script or an automation, or presses a button. */
  activate(entityId: string): Promise<boolean>;
  commandCovers(entityIds: readonly string[], command: CoverCommand): Promise<boolean>;
  setCoverPosition(entityId: string, percent: number): Promise<boolean>;
  setClimatePower(entityId: string, on: boolean): Promise<boolean>;
  setClimatePreset(entityId: string, preset: string): Promise<boolean>;
  setClimateTarget(entityId: string, temperature: number): Promise<boolean>;
  setLightBrightness(entityId: string, percent: number): Promise<boolean>;
  setLightColor(entityId: string, color: HueSaturation): Promise<boolean>;
  setLightKelvin(entityId: string, kelvin: number): Promise<boolean>;
  setLightPower(entityIds: readonly string[], on: boolean): Promise<boolean>;
}

/** The single object features receive. They know nothing about Home Assistant itself. */
export interface RoomSession {
  readonly room: Room;
  readonly entities: EntityReader;
  readonly actions: RoomActions;
  readonly localize: Localizer;
}
