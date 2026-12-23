import type { Room } from "#domain";
import type { Connection } from "#gateway";
import type { RoomConfig, RoomDraft, RoomSuggestion } from "./draft";

/** What the editor needs from the integration. Only works for administrators. */
export interface EditorGateway {
  list(): Promise<readonly RoomDraft[]>;
  suggest(area: string): Promise<RoomSuggestion>;
  /** The room as a display would receive it, without saving it. */
  preview(name: string, config: RoomConfig): Promise<Room>;
  /** Resolves to the slug, which is part of the address of the room. */
  save(draft: RoomDraft): Promise<string>;
  remove(slug: string): Promise<void>;
}

export function createEditorGateway(connection: Connection): EditorGateway {
  const send = <T>(command: string, data: object = {}): Promise<T> =>
    connection.sendMessagePromise<T>({ type: `room_panels/editor/${command}`, ...data });
  return {
    list: () => send("list"),
    suggest: (area) => send("suggest", { area }),
    preview: (name, config) => send("preview", { name, config }),
    save: async (draft) => (await send<{ slug: string }>("save", { ...draft })).slug,
    remove: (slug) => send("delete", { slug }),
  };
}

/** The reason Home Assistant gave for refusing a command. */
export function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "unknown";
}
