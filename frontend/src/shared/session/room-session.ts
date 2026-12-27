import type {
  CoverCommand,
  HouseStatus,
  HueSaturation,
  Room,
  StatusRequest,
  ThermostatSchedule,
} from "#shared/domain";
import type { Localizer } from "#shared/i18n";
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
  setPower(entityIds: readonly string[], on: boolean): Promise<boolean>;
}

/** What Home Assistant sends while a live video is set up. */
export type StreamMessage =
  | { readonly type: "session"; readonly session_id: string }
  | { readonly type: "answer"; readonly answer: string }
  | { readonly type: "candidate"; readonly candidate: RTCIceCandidateInit }
  | { readonly type: "error"; readonly message: string };

/** Command payload to set or extend a manual hold on a scheduled thermostat. */
export interface ThermostatHoldCommand {
  readonly value?: string;
  readonly until?: string;
  readonly minutes?: number;
  readonly end?: "next";
}

/** What features can ask for besides the states of the room. */
export interface House {
  /** Returns how to stop. */
  watchStatus(request: StatusRequest, onStatus: (status: HouseStatus) => void): () => void;
  /** How to receive live video directly. Rejects if a camera cannot do that. */
  streamConfig(entityId: string): Promise<{
    readonly configuration: RTCConfiguration;
    readonly dataChannel?: string;
  }>;
  /** Asks for live video. Returns how to end it. */
  offerStream(
    entityId: string,
    offer: string,
    onMessage: (message: StreamMessage) => void,
  ): () => void;
  sendCandidate(entityId: string, sessionId: string, candidate: RTCIceCandidateInit): void;
  /** Watches a thermostat's schedule while its popup is open. Pushes `null` when unscheduled or unsupported. */
  watchThermostatSchedule?(
    entityId: string,
    onSchedule: (schedule: ThermostatSchedule | null) => void,
  ): () => void;
  /** Sets or extends a temporary manual hold on a thermostat. */
  holdThermostat?(entityId: string, hold: ThermostatHoldCommand): Promise<boolean>;
  /** Ends a manual hold and returns the thermostat to its schedule. */
  releaseThermostat?(entityId: string): Promise<boolean>;
}

/** The single object features receive. They know nothing about Home Assistant itself. */
export interface RoomSession {
  readonly room: Room;
  readonly entities: EntityReader;
  readonly actions: RoomActions;
  readonly house: House;
  readonly localize: Localizer;
}
