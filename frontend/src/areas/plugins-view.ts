import {
  mdiCalendarCheckOutline,
  mdiClockOutline,
  mdiLightbulbOutline,
  mdiMotionSensor,
  mdiRadiator,
  mdiShieldOutline,
  mdiWindowClosedVariant,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { House, PluginKey } from "#domain";
import { buttonReset } from "#ui";
import { type AreasHass, listDomainEntities } from "./hass";
import { areasStyles } from "./styles";
import type { AreasTexts } from "./texts";

const PLUGIN_ORDER: readonly (readonly [PluginKey, string])[] = [
  ["lights", mdiLightbulbOutline],
  ["heating", mdiRadiator],
  ["openings", mdiWindowClosedVariant],
  ["presence", mdiMotionSensor],
  ["in_use", mdiCalendarCheckOutline],
  ["schedules", mdiClockOutline],
  ["alarm", mdiShieldOutline],
];

/** Switches for the plugins stored in `House.plugins`, plus the alarm entity when enabled. */
@customElement("rp-areas-plugins")
export class AreasPluginsView extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        max-width: 760px;
      }
      .plugin-row {
        min-height: 58px;
      }
      .alarm-card {
        margin-top: 12px;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) source?: AreasHass;

  protected override render(): TemplateResult {
    const { house, texts } = this;
    const alarmOn = house.plugins.includes("alarm");
    const alarmEntities = alarmOn ? listDomainEntities(this.source, ["alarm_control_panel"]) : [];

    return html`
      <div class="card">
        ${PLUGIN_ORDER.map(([key, icon]) => {
          const enabled = house.plugins.includes(key);
          const title = texts[`plugin_${key}`];
          const desc = texts[`plugin_${key}_desc`];
          return html`
            <div class="row plugin-row">
              <rp-icon class="row-icon" .path=${icon}></rp-icon>
              <div class="grow">
                <strong>${title}</strong>
                <small>${desc}</small>
              </div>
              <button
                class="sw"
                role="switch"
                aria-label=${title}
                aria-checked=${enabled}
                data-plugin=${key}
                @click=${this.toggle}
              ></button>
            </div>
          `;
        })}
      </div>
      <p class="note">${texts.plugins_note}</p>
      ${
        alarmOn
          ? html`
              <div class="card alarm-card">
                <div class="row">
                  <rp-icon class="row-icon" .path=${mdiShieldOutline}></rp-icon>
                  <div class="grow"><strong>${texts.alarm_panel}</strong></div>
                  <select
                    class="field"
                    aria-label=${texts.alarm_panel}
                    .value=${house.alarm ?? ""}
                    @change=${this.changeAlarm}
                  >
                    <option value="">${texts.none}</option>
                    ${
                      house.alarm && !alarmEntities.some((e) => e.id === house.alarm)
                        ? html`<option value=${house.alarm} ?selected=${true}>${house.alarm}</option>`
                        : nothing
                    }
                    ${alarmEntities.map(
                      (opt) => html`
                        <option value=${opt.id} ?selected=${opt.id === house.alarm}>${opt.name}</option>
                      `,
                    )}
                  </select>
                </div>
                <p class="note">${texts.alarm_panel_note}</p>
              </div>
            `
          : nothing
      }
    `;
  }

  private toggle(event: Event): void {
    const plugin = (event.currentTarget as HTMLElement).dataset["plugin"] as PluginKey | undefined;
    if (!plugin) return;
    this.dispatchEvent(new CustomEvent("plugin-toggle", { detail: plugin }));
  }

  private changeAlarm(event: Event): void {
    const value = (event.currentTarget as HTMLSelectElement).value || null;
    this.dispatchEvent(new CustomEvent("alarm-change", { detail: value }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-plugins": AreasPluginsView;
  }
}
