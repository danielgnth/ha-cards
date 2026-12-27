import {
  mdiBluetooth,
  mdiClockOutline,
  mdiLightbulbOutline,
  mdiMotionSensor,
  mdiRadiator,
  mdiShieldOutline,
  mdiTrashCanOutline,
  mdiWindowClosedVariant,
  mdiWindowShutterOpen,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  type AreasHass,
  type AreasTexts,
  areasStyles,
  type EntitySelect,
  entityFriendlyName,
  listDomainEntities,
} from "#shared/areas-kit";
import type { House, PluginKey, Tracker } from "#shared/domain";
import { addTracker, removeTracker, updateTracker } from "#shared/house";
import { buttonReset } from "#shared/ui";
import "#shared/areas-kit";

const PLUGIN_ORDER: readonly (readonly [PluginKey, string])[] = [
  ["lights", mdiLightbulbOutline],
  ["heating", mdiRadiator],
  ["openings", mdiWindowClosedVariant],
  ["airing", mdiWindowShutterOpen],
  ["presence", mdiMotionSensor],
  ["schedules", mdiClockOutline],
  ["alarm", mdiShieldOutline],
];

const TRACKER_ICONS: readonly (readonly [string, string])[] = [
  ["", "Initials"],
  ["mdi:account", "Person"],
  ["mdi:watch", "Watch"],
  ["mdi:cellphone", "Phone"],
  ["mdi:laptop", "Laptop"],
  ["mdi:key-variant", "Keys"],
  ["mdi:cat", "Cat"],
  ["mdi:dog", "Dog"],
  ["mdi:car", "Car"],
];

/** Switches for the plugins stored in `House.plugins`, plus Presence trackers and Alarm panel. */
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
      .extra-card {
        margin-top: 12px;
      }
      .tracker-row {
        display: grid;
        grid-template-columns: minmax(90px, 1fr) 110px minmax(140px, 1.4fr) auto;
        gap: 8px;
        align-items: center;
        padding: 8px 0;
      }
      .tracker-row + .tracker-row {
        border-top: 1px solid var(--ba-line);
      }
      .tracker-row .field {
        width: 100%;
      }
      @media (max-width: 600px) {
        .tracker-row {
          grid-template-columns: 1fr 1fr;
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) source?: AreasHass;

  protected override render(): TemplateResult {
    const { house, texts } = this;
    const presenceOn = house.plugins.includes("presence");
    const alarmOn = house.plugins.includes("alarm");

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
      ${presenceOn ? this.renderTrackersCard() : nothing}
      ${alarmOn ? this.renderAlarmCard() : nothing}
    `;
  }

  private renderTrackersCard(): TemplateResult {
    const { house, texts } = this;
    const trackers = house.trackers ?? [];
    const sensors = listDomainEntities(this.source, ["sensor", "device_tracker"]);
    return html`
      <div class="card extra-card">
        <h3>
          <rp-icon .path=${mdiBluetooth}></rp-icon>
          ${texts.ed_trackers_title}
        </h3>
        <p class="note" style="margin-top:0;margin-bottom:8px">${texts.ed_trackers_note}</p>
        ${trackers.map((tracker) => this.renderTrackerRow(tracker, sensors))}
        <rp-entity-select
          add
          .label=${texts.ed_tracker_add}
          .options=${sensors}
          .used=${new Set(trackers.map(({ entity }) => entity))}
          .source=${this.source}
          .texts=${texts}
          @change=${this.onAddTracker}
        ></rp-entity-select>
      </div>
    `;
  }

  private renderTrackerRow(
    tracker: Tracker,
    sensors: readonly { readonly id: string; readonly name: string }[],
  ): TemplateResult {
    const { texts } = this;
    return html`
      <div class="tracker-row">
        <input
          class="field"
          type="text"
          placeholder=${texts.ed_tracker_name}
          aria-label=${texts.ed_tracker_name}
          data-tracker=${tracker.id}
          .value=${tracker.name}
          @change=${this.onTrackerName}
        />
        <select
          class="field"
          aria-label=${texts.ed_tracker_icon}
          data-tracker=${tracker.id}
          .value=${tracker.icon ?? ""}
          @change=${this.onTrackerIcon}
        >
          ${TRACKER_ICONS.map(
            ([val, label]) =>
              html`<option value=${val} ?selected=${(tracker.icon ?? "") === val}>${val ? label : texts.ed_tracker_initials}</option>`,
          )}
        </select>
        <rp-entity-select
          data-tracker=${tracker.id}
          .label=${texts.ed_tracker_sensor}
          .value=${tracker.entity}
          .options=${sensors}
          .source=${this.source}
          .texts=${texts}
          @change=${this.onTrackerEntity}
        ></rp-entity-select>
        <button
          class="lnk del"
          aria-label=${texts.confirm_remove}
          data-tracker=${tracker.id}
          @click=${this.onRemoveTracker}
        >
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>
        </button>
      </div>
    `;
  }

  private renderAlarmCard(): TemplateResult {
    const { house, texts } = this;
    const alarmEntities = listDomainEntities(this.source, ["alarm_control_panel"]);
    return html`
      <div class="card extra-card">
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
    `;
  }

  private emitHouse(house: House): void {
    this.dispatchEvent(new CustomEvent<House>("house-edit", { detail: house }));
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

  /** Begins with its sensor, as a tracker without one means nothing. */
  private onAddTracker(event: Event): void {
    const select = event.currentTarget as EntitySelect;
    const entity = select.value;
    select.value = "";
    if (!entity) return;
    // Bermuda and ESPresense call it "Watch Area" or "Watch Room".
    const name = entityFriendlyName(this.source, entity).replace(
      /\s+(area|room|bereich|raum)$/i,
      "",
    );
    const { house } = addTracker(this.house, name, entity, null);
    this.emitHouse(house);
  }

  private onTrackerName(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const id = input.dataset["tracker"];
    if (!id) return;
    const name = input.value.trim() || this.texts.ed_tracker_default;
    this.emitHouse(updateTracker(this.house, id, { name }));
  }

  private onTrackerIcon(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    const id = select.dataset["tracker"];
    if (!id) return;
    this.emitHouse(updateTracker(this.house, id, { icon: select.value || null }));
  }

  private onTrackerEntity(event: Event): void {
    const select = event.currentTarget as EntitySelect;
    const id = select.dataset["tracker"];
    if (!id || !select.value) return;
    this.emitHouse(updateTracker(this.house, id, { entity: select.value }));
  }

  private onRemoveTracker(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["tracker"];
    if (!id) return;
    this.emitHouse(removeTracker(this.house, id));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-plugins": AreasPluginsView;
  }
}
