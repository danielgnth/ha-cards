import {
  mdiChevronRight,
  mdiHome,
  mdiLightbulbOutline,
  mdiMotionSensor,
  mdiWaterPercent,
  mdiWindowOpenVariant,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { resolveIcon } from "#features/floorplan";
import { type AreasHass, areasStyles, formatText, type HouseGateway } from "#shared/areas-kit";
import type {
  AreaInfo,
  EntityStates,
  FloorInfo,
  House,
  RoomSummary,
  ScheduleState,
} from "#shared/domain";
import { buttonReset } from "#shared/ui";
import { type FloorOfRooms, type RoomStatus, roomStatus, roomsByFloor } from "./status";
import { type RoomTexts, roomTextsFor } from "./texts";
import "./room-page";

/**
 * All rooms by floor with how they are right now, or one of them with everything about it. Fires
 * `room-open` with the id of an area, or nothing to go back. Whatever is in the slot `map` is
 * shown with the room that is open.
 */
@customElement("rp-areas-rooms")
export class AreasRooms extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      section + section {
        margin-top: 22px;
      }
      h2 {
        margin-bottom: 10px;
        font-size: 15px;
        color: var(--ba-sub);
      }
      .rooms {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 268px), 1fr));
        gap: 12px;
      }
      .room {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        gap: 2px 12px;
        align-content: start;
        align-items: center;
        text-align: left;
        color: var(--ba-fg);
        transition: border-color 160ms ease;
      }
      .room:hover {
        border-color: var(--ba-pri);
      }
      .room > rp-icon {
        color: var(--ba-sub);
        --rp-icon-size: 22px;
      }
      .name {
        line-height: 26px;
        overflow: hidden;
        font-size: 15px;
        font-weight: 500;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .temperature {
        line-height: 26px;
        font-size: 20px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
      }
      .heating,
      .facts {
        grid-column: 2 / -1;
        min-width: 0;
        min-height: 18px;
        color: var(--ba-sub);
        font-size: 12px;
      }
      .heating {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .heating > span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .heating > i {
        flex: none;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--room-color, var(--ba-sub));
      }
      .ov-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 0 6px;
        border: 1px solid var(--ov-color, var(--ba-pri));
        border-radius: 9px;
        color: var(--ba-fg);
        font-size: 11px;
        font-weight: 500;
        line-height: 17px;
        flex: none;
        max-width: 120px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ov-pill em {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--ov-color, var(--ba-pri));
        flex: none;
      }
      .facts {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 12px;
        margin-top: 6px;
        --rp-icon-size: 15px;
      }
      .facts span {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .facts .on {
        color: var(--ba-warn);
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) floors: readonly FloorInfo[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  @property({ attribute: false }) panels: readonly RoomSummary[] = [];
  @property({ attribute: false }) scheduleState?: ScheduleState | undefined;
  @property({ attribute: false }) savedManualLayerIds?: readonly string[] | undefined;
  @property({ attribute: false }) source?: AreasHass | undefined;
  @property({ attribute: false }) gateway?: HouseGateway | undefined;
  /** The area that is open. */
  @property({ attribute: false }) roomId?: string | undefined;
  @property({ attribute: false }) dimension: "2d" | "3d" = "2d";

  private get texts(): RoomTexts {
    return roomTextsFor(this.source?.locale.language ?? "en");
  }

  protected override render(): TemplateResult {
    const area = this.areas.find(({ id }) => id === this.roomId);
    if (area) return this.renderRoom(area);
    if (this.areas.length === 0)
      return html`<div class="card"><p class="note">${this.texts.no_rooms}</p></div>`;
    return html`${roomsByFloor(this.areas, this.floors, this.house).map((floor) => this.renderFloor(floor))}`;
  }

  private renderRoom(area: AreaInfo): TemplateResult {
    return html`
      <rp-areas-room
        .area=${area}
        .house=${this.house}
        .areas=${this.areas}
        .floors=${this.floors}
        .states=${this.states}
        .panels=${this.panels}
        .scheduleState=${this.scheduleState}
        .savedManualLayerIds=${this.savedManualLayerIds}
        .source=${this.source}
        .gateway=${this.gateway}
        .dimension=${this.dimension}
        .texts=${this.texts}
      ><slot name="map" slot="map"></slot></rp-areas-room>
    `;
  }

  private renderFloor({ name, areas }: FloorOfRooms): TemplateResult {
    return html`
      <section>
        <h2>${name ?? this.texts.other_floor}</h2>
        <div class="rooms">${areas.map((area) => this.renderCard(area))}</div>
      </section>
    `;
  }

  private renderCard(area: AreaInfo): TemplateResult {
    const status = roomStatus(area, this);
    const { temperature, unit, heating } = status;
    return html`
      <button class="card room" data-area=${area.id} @click=${this.open}>
        <rp-icon .path=${resolveIcon(area.icon, mdiHome)}></rp-icon>
        <span class="name">${area.name}</span>
        ${
          temperature
            ? html`<span class="temperature">${temperature} ${unit ?? "°C"}</span>`
            : html`<rp-icon .path=${mdiChevronRight}></rp-icon>`
        }
        ${
          heating
            ? html`<div class="heating" style="--room-color:${heating.color}">
                <i></i>
                ${
                  !heating.problem && heating.override
                    ? html`
                        <span>${heating.value}</span>
                        <span class="ov-pill" style="--ov-color:${heating.override.color}">
                          <em></em>${heating.override.name}
                        </span>
                        ${heating.override.until ? html`<span>${heating.override.until}</span>` : nothing}
                      `
                    : html`<span>${heating.value} · ${heating.problem?.text ?? heating.reason}</span>`
                }
              </div>`
            : nothing
        }
        ${this.renderFacts(status)}
      </button>
    `;
  }

  private renderFacts(status: RoomStatus): TemplateResult {
    const { texts } = this;
    const { lightsOn, open, isOccupied, humidity, isSetUp } = status;
    const isQuiet = !(lightsOn || open.length || isOccupied || humidity !== undefined);
    return html`
      <div class="facts">
        ${
          lightsOn > 0
            ? html`<span class="on"><rp-icon .path=${mdiLightbulbOutline}></rp-icon>${count(lightsOn, texts.lights_on_one, texts.lights_on_many)}</span>`
            : nothing
        }
        ${
          open.length > 0
            ? html`<span class="on"><rp-icon .path=${mdiWindowOpenVariant}></rp-icon>${count(open.length, texts.open_one, texts.open_many)}</span>`
            : nothing
        }
        ${isOccupied ? html`<span><rp-icon .path=${mdiMotionSensor}></rp-icon>${texts.occupied}</span>` : nothing}
        ${
          humidity === undefined
            ? nothing
            : html`<span><rp-icon .path=${mdiWaterPercent}></rp-icon>${Math.round(humidity)} %</span>`
        }
        ${isQuiet ? html`<span>${isSetUp ? texts.quiet : texts.nothing_known}</span>` : nothing}
      </div>
    `;
  }

  private open(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["area"];
    this.dispatchEvent(new CustomEvent("room-open", { detail }));
  }
}

const count = (n: number, one: string, many: string): string =>
  n === 1 ? one : formatText(many, { n });

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-rooms": AreasRooms;
  }
}
