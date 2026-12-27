import type { Connection } from "#shared/gateway";

/**
 * The frontend's `hass` object. Home Assistant's form elements need all of it, we
 * only read what is listed here. Unlike displays, the editor may use every state.
 */
export interface Hass {
  readonly connection: Connection;
  readonly locale: { readonly language: string };
  readonly states: Readonly<
    Record<string, { readonly attributes: { readonly friendly_name?: string } } | undefined>
  >;
}
