import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { Hass } from "./hass";
import type { RoomDraft, SharedConfig } from "./protocol.generated";
import type { Defaults, Group } from "./shared-config";
import { cardStyles } from "./styles";
import type { EditorTexts } from "./texts";
import "./layout";
import "./shared-fields";

const CARDS: readonly Group[] = ["climate_presets", "tabs", "notifications"];

/** The settings for all rooms. Fires `defaults-changed` with all of them. */
@customElement("rp-editor-global")
export class EditorGlobal extends LitElement {
  static override styles = [
    cardStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
    `,
  ];

  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) defaults!: Defaults;
  @property({ attribute: false }) rooms: readonly RoomDraft[] = [];

  /** Without a display that can be turned off, there is nothing to set. */
  @property({ attribute: false }) hasScreens = false;

  protected override render(): TemplateResult {
    const { texts } = this;
    return html`
      <ha-card>
        <h2>${texts.global_title}</h2>
        <p>${texts.global_help}</p>
        ${this.renderGroup("language")}
      </ha-card>
      <ha-card>
        <h2>${texts.layout}</h2>
        <rp-editor-layout .texts=${texts} .values=${this.defaults} @shared-changed=${this.change}></rp-editor-layout>
      </ha-card>
      ${[...CARDS, ...(this.hasScreens ? (["screen"] as const) : [])].map((group) => html`<ha-card>${this.renderGroup(group, true)}</ha-card>`)}
    `;
  }

  private renderGroup(group: Group, isCard = false): TemplateResult {
    return html`
      <rp-editor-shared
        data-group=${group}
        .hass=${this.hass}
        .texts=${this.texts}
        .group=${group}
        .config=${this.defaults}
        .isCard=${isCard}
        .others=${this.rooms}
        @shared-changed=${this.change}
      ></rp-editor-shared>
    `;
  }

  private change(event: CustomEvent<SharedConfig>): void {
    const detail = { ...this.defaults, ...event.detail };
    this.dispatchEvent(new CustomEvent("defaults-changed", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-global": EditorGlobal;
  }
}
