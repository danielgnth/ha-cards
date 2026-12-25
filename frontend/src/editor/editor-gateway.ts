import type { Room } from "#domain";
import type { Connection } from "#gateway";
import type { RoomDraft, RoomSuggestion } from "./draft";
import type { Defaults } from "./shared-config";

/** A display that logged in with a code. */
export interface Display {
  readonly id: string;
  /** The room it showed when it was paired. */
  readonly name: string;
  readonly address: string | null;
  readonly last_used: string | null;
}

/** What the editor needs from the integration. Only works for administrators. */
export interface EditorGateway {
  list(): Promise<readonly RoomDraft[]>;
  suggest(area: string): Promise<RoomSuggestion>;
  /** The room as a display would receive it, without saving it. */
  preview(draft: RoomDraft, defaults: Defaults): Promise<Room>;
  /** Resolves to the slug, which is part of the address of the room. */
  save(draft: RoomDraft): Promise<string>;
  remove(slug: string): Promise<void>;
  /** The global settings. */
  defaults(): Promise<Defaults>;
  saveDefaults(defaults: Defaults): Promise<void>;
  displays(): Promise<readonly Display[]>;
  /** Logs in the display that shows this code. */
  pairDisplay(code: string): Promise<Display>;
  removeDisplay(id: string): Promise<void>;
  /** Shows something on the displays of a room. */
  notify(slug: string, title: string, message: string): Promise<void>;
}

export function createEditorGateway(connection: Connection): EditorGateway {
  const send = <T>(command: string, data: object = {}): Promise<T> =>
    connection.sendMessagePromise<T>({ type: `room_panels/editor/${command}`, ...data });
  return {
    list: () => send("list"),
    suggest: (area) => send("suggest", { area }),
    preview: (draft, defaults) => send("preview", { ...draft, defaults }),
    save: async (draft) => (await send<{ slug: string }>("save", { ...draft })).slug,
    remove: (slug) => send("delete", { slug }),
    defaults: () => send("defaults"),
    saveDefaults: (defaults) => send("save_defaults", { defaults }),
    displays: () => send("displays"),
    pairDisplay: (code) => send("pair_display", { code }),
    removeDisplay: (id) => send("remove_display", { display_id: id }),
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
