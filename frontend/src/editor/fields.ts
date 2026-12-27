import { html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Hass } from "./hass";
import type { EditorTexts } from "./texts";

/**
 * One line of a form, for a setting of that name. Its label is the text of the same name,
 * unless another is given.
 */
export interface Field<Name extends string = string> {
  readonly name: Name;
  readonly selector: object;
  readonly label?: keyof EditorTexts;
  readonly required?: boolean;
  /** Fields that Home Assistant takes into account. */
  readonly context?: Readonly<Record<string, string>>;
}

export const field = <Name extends string>(
  name: Name,
  selector: object,
  label?: keyof EditorTexts,
): Field<Name> => ({ name, selector, ...(label && { label }) });

export const textField = <Name extends string>(name: Name, label?: keyof EditorTexts) =>
  field(name, { text: {} }, label);

/** One of a few things. Without a mode, Home Assistant shows up to five as radio buttons. */
export const selectField = <Name extends string>(
  name: Name,
  options: readonly { readonly value: string; readonly label: string }[],
  label?: keyof EditorTexts,
): Field<Name> => ({
  ...field(name, { select: { mode: "dropdown", options } }, label),
  required: true,
});

export const switchField = <Name extends string>(name: Name) => field(name, { boolean: {} });

export const entityField = <Name extends string>(
  name: Name,
  filter: { readonly domain: string | readonly string[]; readonly device_class?: string },
  label?: keyof EditorTexts,
) => field(name, { entity: { filter } }, label);

/** Several entities, of any kind without a domain. */
export const entitiesField = <Name extends string>(
  name: Name,
  domain?: string | readonly string[],
) => field(name, { entity: { multiple: true, ...(domain && { filter: { domain } }) } });

/**
 * A form for some fields of `data`. Fires `fields-changed` with only those that changed,
 * so what is shown in place of a missing one is never stored by accident.
 */
@customElement("rp-editor-fields")
export class EditorFields extends LitElement {
  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) data: object = {};
  @property({ attribute: false }) fields: readonly Field[] = [];

  protected override render(): TemplateResult {
    const { texts } = this;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${this.data}
        .schema=${this.fields}
        .computeLabel=${labels(texts)}
        @value-changed=${this.change}
      ></ha-form>
    `;
  }

  private change(event: CustomEvent<{ value: object }>): void {
    event.stopPropagation();
    const before = new Map(Object.entries(this.data));
    const after = new Map(Object.entries(event.detail.value));
    const changes = this.fields
      .map(({ name }) => [name, after.get(name)] as const)
      .filter(([name, value]) => value !== before.get(name));
    if (changes.length === 0) return;
    const detail = Object.fromEntries(changes);
    this.dispatchEvent(new CustomEvent("fields-changed", { detail }));
  }
}

const cache = new WeakMap<EditorTexts, (field: Field) => string>();

/** The same function each time, or forms would update whenever anything in the home does. */
function labels(texts: EditorTexts): (field: Field) => string {
  const known = cache.get(texts);
  if (known) return known;
  const label = ({ name, label }: Field): string =>
    texts[label ?? (name as keyof EditorTexts)] ?? name;
  cache.set(texts, label);
  return label;
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-fields": EditorFields;
  }
}
