import {
  mdiArrowLeftRight,
  mdiDoorClosed,
  mdiGarage,
  mdiLightbulbOutline,
  mdiTrashCanOutline,
  mdiWindowClosedVariant,
  mdiWindowShutter,
} from "@mdi/js";
import { html, nothing, type TemplateResult } from "lit";
import { isOpeningOpen, itemIcon, shutterClosedPercent } from "#features/floorplan";
import {
  type AreasHass,
  type AreasTexts,
  entityFriendlyName,
  formatText,
  listDomainEntities,
  openingDisplayName,
  usedBy,
} from "#shared/areas-kit";
import type {
  AreaInfo,
  EntityStates,
  GlowShape,
  House,
  Opening,
  OpeningKind,
  Plan,
  PlanItem,
} from "#shared/domain";
import {
  DEFAULT_LIGHT_ANGLE,
  DEFAULT_LIGHT_DIRECTION,
  DEFAULT_LIGHT_REACH,
  ITEM_SIZES,
  roomAt,
  wallLength,
} from "#shared/house";
import "#shared/areas-kit";

export interface DetailItemCallbacks {
  readonly renderBack: () => TemplateResult;
  readonly onTextFocus: () => void;
  readonly onTextBlur: () => void;
  readonly onOpeningNameInput: (e: Event) => void;
  readonly onOpeningNameBlur: (e: Event) => void;
  readonly onOpeningKind: (e: Event) => void;
  readonly onOpeningEntity: (e: Event) => void;
  readonly onOpeningAlarmToggle: () => void;
  readonly onOpeningWidth: (e: Event) => void;
  readonly onOpeningDouble: (e: Event) => void;
  readonly onOpeningOutwards: (e: Event) => void;
  readonly onOpeningHinge: (e: Event) => void;
  readonly onShutterLiveSlide: (e: Event) => void;
  readonly onUnplaceOpening: () => void;
  readonly askDeleteOpening: () => void;
  readonly cancelDeleteOpening: () => void;
  readonly confirmDeleteOpening: () => void;
  readonly onItemAreaChange: (e: Event) => void;
  readonly onItemShape: (e: Event) => void;
  readonly onItemNumber: (e: Event) => void;
  readonly onRemoveItem: () => void;
  /** Presses a button of Home Assistant. */
  readonly onButton: (e: Event) => void;
}

export function openingIcon(kind: OpeningKind): string {
  if (kind === "door") return mdiDoorClosed;
  if (kind === "garage") return mdiGarage;
  return mdiWindowClosedVariant;
}

export function openingMaxWidth(house: House, opening: Opening): number {
  const place = opening.place;
  if (!place) return 4;
  const plan = house.plans.find((p) => p.id === place.plan);
  const wall = plan?.walls.find((w) => w.id === place.wall);
  return wall ? Math.min(6, Math.max(0.4, wallLength(wall))) : 4;
}

export function isOpeningPlaced(house: House, opening: Opening): boolean {
  const place = opening.place;
  if (!place) return false;
  const plan = house.plans.find((p) => p.id === place.plan);
  return Boolean(plan?.walls.some((w) => w.id === place.wall));
}

export function formatOpeningSummary(
  opening: Opening,
  open: boolean,
  closedPct: number,
  texts: AreasTexts,
): string {
  const parts: string[] = [];
  if (opening.contact) parts.push(open ? texts.status_open : texts.status_closed);
  if (opening.shutter) {
    parts.push(
      closedPct === 100
        ? texts.shutter_closed
        : closedPct > 0
          ? formatText(texts.shutter_part, { n: closedPct })
          : texts.shutter_open,
    );
  }
  return parts.join(" · ");
}

export function renderOpeningDetail(
  house: House,
  areas: readonly AreaInfo[],
  states: EntityStates,
  opening: Opening,
  confirmDelete: boolean,
  source: AreasHass | undefined,
  texts: AreasTexts,
  cb: DetailItemCallbacks,
): TemplateResult {
  const area = areas.find((a) => a.id === opening.area);
  const alarmOn = house.plugins.includes("alarm");
  const contacts = listDomainEntities(source, ["binary_sensor"]);
  const shutters = listDomainEntities(source, ["cover"]);
  const kinds: readonly OpeningKind[] = ["window", "door", "garage", "passage"];

  return html`
    <div class="col">
      ${cb.renderBack()}
      <div class="card">
        <h2>
          <rp-icon .path=${openingIcon(opening.kind)}></rp-icon>
          ${openingDisplayName(opening, areas, texts)}
          <small>${area?.name ?? opening.area ?? ""}</small>
        </h2>
        <div class="section-gap">
          <div class="row">
            <div class="grow">${texts.name}</div>
            <input
              class="field"
              type="text"
              aria-label=${texts.name}
              .value=${opening.name ?? ""}
              @focus=${cb.onTextFocus}
              @input=${cb.onOpeningNameInput}
              @blur=${cb.onOpeningNameBlur}
            />
          </div>
          <div class="row">
            <div class="grow">${texts.kind}</div>
            <select
              class="field"
              aria-label=${texts.kind}
              .value=${opening.kind}
              @change=${cb.onOpeningKind}
            >
              ${kinds.map(
                (kind) => html`
                  <option value=${kind} ?selected=${kind === opening.kind}>
                    ${texts[`kind_${kind}`]}
                  </option>
                `,
              )}
            </select>
          </div>
          ${
            opening.kind !== "passage"
              ? renderOpeningBindings(
                  house,
                  areas,
                  opening,
                  contacts,
                  shutters,
                  alarmOn,
                  source,
                  texts,
                  cb,
                )
              : nothing
          }
        </div>
      </div>
      ${renderOpeningSizeCard(house, opening, texts, cb)}
    </div>

    <div class="col">
      ${renderOpeningNowCard(house, areas, states, opening, confirmDelete, texts, cb)}
    </div>
  `;
}

function renderOpeningBindings(
  house: House,
  areas: readonly AreaInfo[],
  opening: Opening,
  contacts: readonly { readonly id: string; readonly name: string }[],
  shutters: readonly { readonly id: string; readonly name: string }[],
  alarmOn: boolean,
  source: AreasHass | undefined,
  texts: AreasTexts,
  cb: DetailItemCallbacks,
): TemplateResult {
  return html`
    <div class="row">
      <div class="grow">${texts.contact}</div>
      <rp-entity-select
          .label=${texts.contact}
          data-field="contact"
          .value=${opening.contact ?? ""}
          .options=${contacts}
          .used=${usedBy(house, opening, "contact")}
          .areas=${areas}
          .areaId=${opening.area}
          .source=${source}
          .texts=${texts}
          @change=${cb.onOpeningEntity}
        ></rp-entity-select>
    </div>
    <div class="row">
      <div class="grow">${texts.shutter}</div>
      <rp-entity-select
          .label=${texts.shutter}
          data-field="shutter"
          .value=${opening.shutter ?? ""}
          .options=${shutters}
          .used=${usedBy(house, opening, "shutter")}
          .areas=${areas}
          .areaId=${opening.area}
          .source=${source}
          .texts=${texts}
          @change=${cb.onOpeningEntity}
        ></rp-entity-select>
    </div>
    ${
      alarmOn
        ? html`
            <div class="row">
              <div class="grow">${texts.secured_by_alarm}</div>
              <button
                class="sw"
                role="switch"
                aria-label=${texts.secured_by_alarm}
                aria-checked=${Boolean(opening.is_alarmed)}
                @click=${cb.onOpeningAlarmToggle}
              ></button>
            </div>
          `
        : nothing
    }
  `;
}

function renderOpeningSizeCard(
  house: House,
  opening: Opening,
  texts: AreasTexts,
  cb: DetailItemCallbacks,
): TemplateResult {
  const maxWidth = openingMaxWidth(house, opening);
  const minWidth = Math.min(0.4, maxWidth);
  const widthM = Math.min(opening.place?.width ?? 1, maxWidth);
  return html`
    <div class="card">
      <h3><rp-icon .path=${mdiArrowLeftRight}></rp-icon>${texts.size_and_opening}</h3>
      <div class="row">
        <div class="grow">
          ${texts.ed_width_m}
        </div>
        <input
          class="field num"
          type="number"
          min=${String(minWidth)}
          max=${String(maxWidth)}
          step="0.05"
          aria-label=${texts.ed_width_m}
          .value=${widthM.toFixed(2)}
          @change=${cb.onOpeningWidth}
        />
      </div>
      ${
        opening.kind !== "garage" && opening.kind !== "passage"
          ? html`
              <div class="row">
                <div class="grow">${texts.sashes}</div>
                <span class="seg">
                  <button aria-pressed=${!opening.is_double} data-double="0" @click=${cb.onOpeningDouble}>
                    ${texts.sashes_one}
                  </button>
                  <button aria-pressed=${Boolean(opening.is_double)} data-double="1" @click=${cb.onOpeningDouble}>
                    ${texts.sashes_two}
                  </button>
                </span>
              </div>
              <div class="row">
                <div class="grow">${texts.opens}</div>
                <span class="seg">
                  <button aria-pressed=${!opening.opens_outwards} data-out="0" @click=${cb.onOpeningOutwards}>
                    ${texts.opens_inwards}
                  </button>
                  <button aria-pressed=${Boolean(opening.opens_outwards)} data-out="1" @click=${cb.onOpeningOutwards}>
                    ${texts.opens_outwards}
                  </button>
                </span>
              </div>
              <div class="row">
                <div class="grow">${texts.hinge}</div>
                <span class="seg">
                  <button aria-pressed=${(opening.hinge ?? "left") === "left"} data-hinge="left" @click=${cb.onOpeningHinge}>
                    ${texts.hinge_left}
                  </button>
                  <button aria-pressed=${opening.hinge === "right"} data-hinge="right" @click=${cb.onOpeningHinge}>
                    ${texts.hinge_right}
                  </button>
                </span>
              </div>
            `
          : nothing
      }
    </div>
  `;
}

function renderOpeningNowCard(
  house: House,
  areas: readonly AreaInfo[],
  states: EntityStates,
  opening: Opening,
  confirmDelete: boolean,
  texts: AreasTexts,
  cb: DetailItemCallbacks,
): TemplateResult {
  const placed = isOpeningPlaced(house, opening);
  const actions = html`
    <div class="opening-actions">
      ${
        placed
          ? html`
              <button class="lnk" @click=${cb.onUnplaceOpening}>
                <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_from_plan}
              </button>
            `
          : nothing
      }
      <button class="lnk del" @click=${cb.askDeleteOpening}>
        <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.delete_opening}
      </button>
    </div>
    ${
      confirmDelete
        ? html`
            <div class="banner warn-box confirm-box" role="alert">
              <span>
                ${formatText(texts.delete_opening_confirm, {
                  name: openingDisplayName(opening, areas, texts),
                })}
              </span>
              <div class="banner-actions">
                <button class="btn-ghost" @click=${cb.cancelDeleteOpening}>${texts.cancel}</button>
                <button class="btn-danger" @click=${cb.confirmDeleteOpening}>${texts.confirm_delete}</button>
              </div>
            </div>
          `
        : nothing
    }
  `;

  if (opening.kind === "passage") {
    return html`<div class="card">${actions}</div>`;
  }
  const open = isOpeningOpen(opening, states);
  const closedPct = shutterClosedPercent(opening, states);
  return html`
    <div class="card">
      <h3><rp-icon .path=${mdiWindowShutter}></rp-icon>${texts.now}</h3>
      ${
        opening.contact
          ? html`
              <div class="row" style=${open ? "--row-color:var(--ba-warn)" : ""}>
                <rp-icon class="row-icon" .path=${openingIcon(opening.kind)}></rp-icon>
                <div class="grow">
                  <strong>${open ? texts.status_open : texts.status_closed}</strong>
                </div>
              </div>
            `
          : html`<p class="note">${texts.no_contact_note}</p>`
      }
      ${
        opening.shutter
          ? html`
              <div class="row">
                <rp-icon class="row-icon" .path=${mdiWindowShutter}></rp-icon>
                <div class="grow">
                  ${texts.shutter}
                  <small>${closedPct}%</small>
                </div>
                <input
                  class="field"
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  aria-label=${texts.shutter}
                  .value=${String(closedPct)}
                  @change=${cb.onShutterLiveSlide}
                />
              </div>
            `
          : nothing
      }
      ${actions}
    </div>
  `;
}

export function renderItemDetail(
  house: House,
  plan: Plan,
  areas: readonly AreaInfo[],
  item: PlanItem,
  source: AreasHass | undefined,
  texts: AreasTexts,
  cb: DetailItemCallbacks,
): TemplateResult {
  const hostRoom = roomAt(plan, [item.x, item.y]);
  const entity = item.entity ?? "";
  // Lamps in several rooms may be on one switch, so its own room comes first.
  const isIn = (areaId: string | null | undefined): boolean =>
    Boolean(areaId && house.areas[areaId]?.lights?.some((l) => l.entity === entity));
  const currentAreaId =
    (isIn(hostRoom?.area) ? hostRoom?.area : Object.keys(house.areas).find(isIn)) ??
    hostRoom?.area ??
    "";
  const areaName = areas.find((a) => a.id === currentAreaId)?.name ?? currentAreaId;
  const name = entity ? entityFriendlyName(source, entity) : texts[`ed_dev_${item.kind}`];
  const shape: GlowShape = item.shape ?? "round";
  const defaults = ITEM_SIZES[item.kind];
  const reach = item.reach ?? defaults.reach ?? DEFAULT_LIGHT_REACH;
  const angle = item.angle ?? defaults.angle ?? DEFAULT_LIGHT_ANGLE;
  const direction = item.direction ?? DEFAULT_LIGHT_DIRECTION;
  const hasCone =
    item.kind === "motion" ||
    item.kind === "presence" ||
    item.kind === "camera" ||
    (item.kind === "light" && shape === "beam");

  return html`
    <div class="col">
      ${cb.renderBack()}
      <div class="card">
        <h2>
          <rp-icon .path=${itemIcon(item, house, { get: (id) => source?.states[id] })}></rp-icon>
          ${name}
          <small>${areaName}</small>
        </h2>
        ${
          item.kind === "light" && entity
            ? html`
                <div class="section-gap">
                  <div class="row">
                    <div class="grow">${texts.area_label}</div>
                    <select
                      class="field"
                      aria-label=${texts.area_label}
                      .value=${currentAreaId}
                      @change=${cb.onItemAreaChange}
                    >
                      <option value="">${texts.none}</option>
                      ${areas.map(
                        (a) =>
                          html`<option value=${a.id} ?selected=${a.id === currentAreaId}>${a.name}</option>`,
                      )}
                    </select>
                  </div>
                </div>
                <p class="note">${texts.light_area_note}</p>
              `
            : nothing
        }
      </div>
    </div>

    <div class="col">
      <div class="card">
        <h3><rp-icon .path=${mdiLightbulbOutline}></rp-icon>${texts.how_it_shines}</h3>
        ${
          item.kind === "light"
            ? html`
                <div class="row">
                  <div class="grow">${texts.shape}</div>
                  <span class="seg">
                    <button aria-pressed=${shape === "round"} data-shape="round" @click=${cb.onItemShape}>
                      ${texts.shape_round}
                    </button>
                    <button aria-pressed=${shape === "beam"} data-shape="beam" @click=${cb.onItemShape}>
                      ${texts.shape_beam}
                    </button>
                  </span>
                </div>
              `
            : nothing
        }
        <div class="row">
          <div class="grow">${texts.reach} (m)</div>
          <input
            class="field num"
            type="number"
            min="0.5"
            max="15"
            step="0.5"
            aria-label=${texts.reach}
            data-prop="reach"
            .value=${String(reach)}
            @change=${cb.onItemNumber}
          />
        </div>
        ${
          hasCone
            ? html`
                <div class="row">
                  <div class="grow">${texts.beam_width} (°)</div>
                  <input
                    class="field num"
                    type="number"
                    min="20"
                    max="170"
                    step="5"
                    aria-label=${texts.beam_width}
                    data-prop="angle"
                    .value=${String(angle)}
                    @change=${cb.onItemNumber}
                  />
                </div>
                <div class="row">
                  <div class="grow">${texts.direction} (°)</div>
                  <input
                    class="field num"
                    type="number"
                    min="-180"
                    max="180"
                    step="5"
                    aria-label=${texts.direction}
                    data-prop="direction"
                    .value=${String(direction)}
                    @change=${cb.onItemNumber}
                  />
                </div>
              `
            : nothing
        }
        <button class="lnk del" @click=${cb.onRemoveItem}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_from_plan}
        </button>
      </div>
    </div>
  `;
}
