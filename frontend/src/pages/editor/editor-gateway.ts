import type { Room } from "#shared/domain";
import type { Connection } from "#shared/gateway";
import type {
  Display,
  EditorSnapshot,
  RoomDraft,
  RoomSuggestion,
  SavedRoom,
} from "./protocol.generated";
import type { Defaults } from "./shared-config";

/** What the editor needs from the integration. Only works for administrators. */
export interface EditorGateway {
  load(): Promise<EditorSnapshot>;
  suggest(area: string): Promise<RoomSuggestion>;
  /** The room as a display would receive it, without saving it. */
  preview(draft: RoomDraft, defaults: Defaults): Promise<Room>;
  save(draft: RoomDraft): Promise<SavedRoom>;
  remove(slug: string): Promise<EditorSnapshot>;
  /** The global settings. */
  saveDefaults(defaults: Defaults): Promise<EditorSnapshot>;
  displays(): Promise<readonly Display[]>;
  /** Logs in the display that shows this code. */
  pairDisplay(code: string): Promise<Display>;
  removeDisplay(id: string): Promise<void>;
  /** Presses buttons of Home Assistant, such as those that turn a screen on. */
  press(buttons: readonly string[]): Promise<void>;
  /** Shows something on the displays of a room. */
  notify(slug: string, title: string, message: string): Promise<void>;
}

export function createEditorGateway(connection: Connection): EditorGateway {
  const send = <T>(command: string, data: object = {}): Promise<T> =>
    connection.sendMessagePromise<T>({ type: `room_panels/editor/${command}`, ...data });
  return {
    load: () => send("load"),
    suggest: (area) => send("suggest", { area }),
    preview: (draft, defaults) => send("preview", { ...draft, defaults }),
    save: (draft) => send("save", { ...draft }),
    remove: (slug) => send("delete", { slug }),
    saveDefaults: (defaults) => send("save_defaults", { defaults }),
    displays: () => send("displays"),
    pairDisplay: (code) => send("pair_display", { code }),
    removeDisplay: (id) => send("remove_display", { display_id: id }),
    press: (buttons) =>
      connection.sendMessagePromise({
        type: "call_service",
        domain: "button",
        service: "press",
        target: { entity_id: buttons },
      }),
    notify: (slug, title, message) =>
      connection.sendMessagePromise({
        type: "call_service",
        domain: "room_panels",
        service: "notify",
        service_data: { rooms: [slug], title, message, id: "test", duration: 30 },
      }),
  };
}

/** The reason Home Assistant gave for refusing a command. */
export function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "unknown";
}
