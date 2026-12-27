import {
  mdiChevronLeft,
  mdiCogOutline,
  mdiCubeOutline,
  mdiDevices,
  mdiFloorPlan,
  mdiHome,
  mdiLightbulbOutline,
  mdiMapMarkerPlusOutline,
  mdiOpenInNew,
  mdiTabletDashboard,
  mdiWindowClosedVariant,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  isOpeningOpen,
  itemIcon,
  lightLiveState,
  resolveIcon,
  shutterClosedPercent,
} from "#features/floorplan";
import {
  type AreasHass,
  areasStyles,
  entityFriendlyName,
  formatText,
  type HouseGateway,
  openingDisplayName,
  textsFor,
} from "#shared/areas-kit";
import type {
  AreaInfo,
  EntityStates,
  FloorInfo,
  House,
  Opening,
  PlanItem,
  RoomSummary,
  ScheduleState,
} from "#shared/domain";
import { lightsIn, roomAt } from "#shared/house";
import { buttonReset } from "#shared/ui";
import { planOf, roomStatus, roomsByFloor } from "./status";
import type { RoomTexts } from "./texts";

/** Asks for a room on the plan of the house. */
export interface RoomPlanDetail {
  readonly area: string;
  readonly dimension: "2d" | "3d";
}

/**
 * Everything about one room: how it is, its schedules, where it is, and what is in it. The page
 * around it puts a map into the slot `map`. All events cross shadow roots.
 */
@customElement("rp-areas-room")
export class AreasRoom extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 14px;
        margin-bottom: 12px;
      }
      header .lnk:last-child {
        margin-left: auto;
      }
      header h2 {
        font-size: 20px;
      }
      header small {
        margin: 0;
      }
      .stats {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
        gap: 12px;
        margin-bottom: 12px;
      }
      .stat {
        padding: 12px 16px;
        text-align: left;
        color: var(--ba-fg);
      }
      .stat span {
        display: block;
        color: var(--ba-sub);
        font-size: 12px;
      }
      .stat strong {
        font-size: 20px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
      }
      .layout {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 12px;
      }
      @media (min-width: 1000px) {
        .layout {
          grid-template-columns: minmax(0, 1fr) 360px;
          align-items: start;
        }
      }
      .map-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 10px;
      }
      .map-head h3 {
        margin: 0;
      }
      .seg button {
        height: 28px;
        padding: 0 12px;
      }
      .links {
        display: flex;
        flex-wrap: wrap;
        gap: 0 14px;
        margin-top: 6px;
      }
      .thing {
        flex: 1;
        min-width: 0;
        min-height: 44px;
        text-align: left;
        color: var(--ba-fg);
      }
      .row input[type="range"] {
        width: 38%;
      }
    `,
  ];

  @property({ attribute: false }) area!: AreaInfo;
  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) floors: readonly FloorInfo[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  @property({ attribute: false }) panels: readonly RoomSummary[] = [];
  @property({ attribute: false }) scheduleState?: ScheduleState | undefined;
  @property({ attribute: false }) savedManualLayerIds?: readonly string[] | undefined;
  @property({ attribute: false }) source?: AreasHass | undefined;
  @property({ attribute: false }) gateway?: HouseGateway | undefined;
  @property({ attribute: false }) dimension: "2d" | "3d" = "2d";
  @property({ attribute: false }) texts!: RoomTexts;

  protected override render(): TemplateResult {
    const { area, texts, house, areas, floors } = this;
    const floor = roomsByFloor(areas, floors, house).find((one) => one.areas.includes(area));
    return html`
      <header>
        <button class="lnk" @click=${this.goBack}>
          <rp-icon .path=${mdiChevronLeft}></rp-icon>${texts.back}
        </button>
        <h2>
          <rp-icon .path=${resolveIcon(area.icon, mdiHome)}></rp-icon>${area.name}
          <small>${floor?.name ?? nothing}</small>
        </h2>
        <button class="lnk" @click=${this.setUp}>
          <rp-icon .path=${mdiCogOutline}></rp-icon>${texts.setup}
        </button>
      </header>
      ${this.renderStats()}
      <div class="layout">
        <div class="col">${this.renderSchedules()}</div>
        <div class="col">
          ${this.renderMap()} ${this.renderLights()} ${this.renderOpenings()} ${this.renderThings()}
        </div>
      </div>
    `;
  }

  private renderStats(): TemplateResult | typeof nothing {
    const { texts, area, house } = this;
    const status = roomStatus(area, this);
    const unit = status.unit ?? "°C";
    const climate = house.areas[area.id]?.heating?.climate;
    const stats: (readonly [string, string, string | null | undefined])[] = [];
    if (status.temperature)
      stats.push([texts.temperature, `${status.temperature} ${unit}`, area.temperature ?? climate]);
    if (status.target) stats.push([texts.target, `${status.target} ${unit}`, climate]);
    if (status.humidity !== undefined)
      stats.push([texts.humidity, `${Math.round(status.humidity)} %`, area.humidity]);
    if (status.hasPresence)
      stats.push([
        texts.presence,
        status.isOccupied ? texts.occupied : texts.empty,
        area.occupancy,
      ]);
    if (stats.length === 0) return nothing;
    return html`
      <div class="stats">
        ${stats.map(
          ([name, value, entity]) => html`
            <button class="card stat" data-entity=${entity ?? ""} @click=${this.showMore}>
              <span>${name}</span><strong>${value}</strong>
            </button>
          `,
        )}
      </div>
    `;
  }

  private renderSchedules(): TemplateResult {
    const { house, area, texts } = this;
    const has = (plugin: House["plugins"][number]): boolean => house.plugins.includes(plugin);
    if (!has("schedules"))
      return html`<div class="card"><p class="note">${texts.no_schedules}</p></div>`;
    const hasShutters =
      has("openings") && house.openings.some((one) => one.area === area.id && one.shutter);
    const kinds = [
      ...(has("heating") ? (["heating"] as const) : []),
      ...(hasShutters ? (["shutters"] as const) : []),
    ];
    return html`
      ${kinds.map(
        (kind) => html`
          <rp-room-schedule
            data-kind=${kind}
            .house=${house}
            .areas=${this.areas}
            .areaId=${area.id}
            .kind=${kind}
            .scheduleState=${this.scheduleState}
            .savedManualLayerIds=${this.savedManualLayerIds}
            .source=${this.source}
            .gateway=${this.gateway}
          ></rp-room-schedule>
        `,
      )}
    `;
  }

  private renderMap(): TemplateResult {
    const { texts, dimension } = this;
    const isDrawn = planOf(this.house, this.area.id) !== undefined;
    return html`
      <div class="card">
        <div class="map-head">
          <h3><rp-icon .path=${mdiFloorPlan}></rp-icon>${texts.on_plan}</h3>
          ${
            isDrawn
              ? html`
                  <span class="seg" role="group" aria-label=${texts.on_plan}>
                    ${(["2d", "3d"] as const).map(
                      (one) => html`
                        <button
                          aria-pressed=${one === dimension}
                          data-dimension=${one}
                          @click=${this.chooseDimension}
                        >${one.toUpperCase()}</button>
                      `,
                    )}
                  </span>
                `
              : nothing
          }
        </div>
        ${
          isDrawn
            ? html`
                <slot name="map"></slot>
                <div class="links">
                  <button class="lnk" data-dimension="2d" @click=${this.openPlan}>
                    <rp-icon .path=${mdiFloorPlan}></rp-icon>${texts.open_2d}
                  </button>
                  <button class="lnk" data-dimension="3d" @click=${this.openPlan}>
                    <rp-icon .path=${mdiCubeOutline}></rp-icon>${texts.open_3d}
                  </button>
                </div>
              `
            : html`
                <p class="note">${texts.not_on_plan}</p>
                <button class="lnk" @click=${this.place}>
                  <rp-icon .path=${mdiMapMarkerPlusOutline}></rp-icon>${texts.place}
                </button>
              `
        }
      </div>
    `;
  }

  private renderLights(): TemplateResult | typeof nothing {
    const { house, area, states, source, texts } = this;
    const lights = house.plugins.includes("lights") ? lightsIn(house, area.id) : [];
    if (lights.length === 0) return nothing;
    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiLightbulbOutline}></rp-icon>${texts.lights}</h3>
        ${lights.map(({ entity, name }) => {
          const { isOn, color } = lightLiveState(entity, states);
          const label = name ?? entityFriendlyName(source, entity);
          return html`
            <div class="row" style=${isOn ? `--row-color:${color}` : ""}>
              <rp-icon class="row-icon" .path=${itemIcon({ kind: "light", entity }, house, states)}></rp-icon>
              <button class="thing" data-entity=${entity} @click=${this.showMore}>
                <strong>${label}</strong>
              </button>
              <button
                class="sw"
                role="switch"
                aria-label=${label}
                aria-checked=${isOn}
                data-entity=${entity}
                @click=${this.toggleLight}
              ></button>
            </div>
          `;
        })}
      </div>
    `;
  }

  private renderOpenings(): TemplateResult | typeof nothing {
    const { house, area, texts } = this;
    const openings = house.plugins.includes("openings")
      ? house.openings.filter(
          (one) => one.area === area.id && (one.contact || one.second_contact || one.shutter),
        )
      : [];
    if (openings.length === 0) return nothing;
    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiWindowClosedVariant}></rp-icon>${texts.openings}</h3>
        ${openings.map((opening) => this.renderOpening(opening))}
      </div>
    `;
  }

  private renderOpening(opening: Opening): TemplateResult {
    const { states } = this;
    const texts = textsFor(this.source?.locale.language ?? "en");
    const isOpen = isOpeningOpen(opening, states);
    const closed = shutterClosedPercent(opening, states);
    const parts = [
      ...(opening.contact || opening.second_contact
        ? [isOpen ? texts.status_open : texts.status_closed]
        : []),
      ...(opening.shutter
        ? [
            closed === 100
              ? texts.shutter_closed
              : closed === 0
                ? texts.shutter_open
                : formatText(texts.shutter_part, { n: closed }),
          ]
        : []),
    ];
    const name = openingDisplayName(opening, this.areas, texts);
    return html`
      <div class="row" style=${isOpen ? "--row-color:var(--ba-warn)" : ""}>
        <rp-icon class="row-icon" .path=${mdiWindowClosedVariant}></rp-icon>
        <button
          class="thing"
          data-entity=${opening.shutter ?? opening.contact ?? opening.second_contact ?? ""}
          @click=${this.showMore}
        >
          <strong>${name}</strong><small>${parts.join(" · ")}</small>
        </button>
        ${
          opening.shutter
            ? html`
                <input
                  class="field"
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  aria-label=${`${name}, ${texts.shutter}`}
                  data-entity=${opening.shutter}
                  .value=${String(closed)}
                  @change=${this.moveShutter}
                />
              `
            : nothing
        }
      </div>
    `;
  }

  /** Whatever else is on the plan in this room: panels, detectors, cameras and the like. */
  private renderThings(): TemplateResult {
    const { house, area, texts, source, states } = this;
    const items = house.plans.flatMap((plan) =>
      plan.items.filter(({ x, y }) => roomAt(plan, [x, y])?.area === area.id),
    );
    const panels = items.flatMap(({ panel }) => this.panels.filter(({ slug }) => slug === panel));
    const isDevice = ({ kind, entity }: PlanItem): boolean => kind !== "light" && Boolean(entity);
    const devices = items.filter(isDevice);
    return html`
      ${
        panels.length > 0
          ? html`
              <div class="card">
                <h3><rp-icon .path=${mdiTabletDashboard}></rp-icon>${texts.panels}</h3>
                ${panels.map(
                  ({ slug, name }) => html`
                    <div class="row">
                      <div class="grow"><strong>${name}</strong></div>
                      <a class="lnk" href="/wall/${slug}" target="_blank" rel="noopener">
                        <rp-icon .path=${mdiOpenInNew}></rp-icon>${texts.open_panel}
                      </a>
                    </div>
                  `,
                )}
              </div>
            `
          : nothing
      }
      ${
        devices.length > 0
          ? html`
              <div class="card">
                <h3><rp-icon .path=${mdiDevices}></rp-icon>${texts.devices}</h3>
                ${devices.map((item) => {
                  const { entity } = item;
                  const id = entity ?? "";
                  const state = states.get(id);
                  const unit = state?.attributes["unit_of_measurement"];
                  return html`
                    <div class="row">
                      <rp-icon class="row-icon" .path=${itemIcon(item, house, states)}></rp-icon>
                      <button class="thing" data-entity=${id} @click=${this.showMore}>
                        <strong>${entityFriendlyName(source, id)}</strong>
                      </button>
                      <small>${state?.state ?? "—"} ${typeof unit === "string" ? unit : ""}</small>
                    </div>
                  `;
                })}
              </div>
            `
          : nothing
      }
    `;
  }

  private announce(type: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private goBack(): void {
    this.announce("room-open");
  }

  private setUp(): void {
    this.announce("room-setup", this.area.id);
  }

  private place(): void {
    this.announce("place-area", { areaId: this.area.id });
  }

  private chooseDimension(event: Event): void {
    this.announce("room-dimension", (event.currentTarget as HTMLElement).dataset["dimension"]);
  }

  private openPlan(event: Event): void {
    const dimension = (event.currentTarget as HTMLElement).dataset["dimension"] as "2d" | "3d";
    this.announce("room-plan", { area: this.area.id, dimension } satisfies RoomPlanDetail);
  }

  /** The dialog of Home Assistant. */
  private showMore(event: Event): void {
    const { entity } = (event.currentTarget as HTMLElement).dataset;
    if (entity) this.announce("hass-more-info", { entityId: entity });
  }

  private toggleLight(event: Event): void {
    const { entity } = (event.currentTarget as HTMLElement).dataset;
    this.announce("light-toggle", { entity });
  }

  private moveShutter(event: Event): void {
    const { value, dataset } = event.currentTarget as HTMLInputElement;
    this.announce("cover-position", { entityId: dataset["entity"], position: 100 - Number(value) });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-room": AreasRoom;
  }
}
