import { mdiClose, mdiContentCopy, mdiSwapHorizontal, mdiTrashCanOutline } from "@mdi/js";
import { html, nothing, type TemplateResult } from "lit";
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
  lampsOf,
  OPENING_SIZES,
  roomAt,
  wallLength,
} from "#shared/house";
import "#shared/areas-kit";

export interface InspectorCallbacks {
  readonly onOpeningField: (event: Event) => void;
  readonly onOpeningEntity: (event: Event) => void;
  readonly onOpeningToggle: (event: Event) => void;
  readonly onOpeningPickExisting: (event: Event) => void;
  readonly onOpeningKeepNew: () => void;
  readonly onOpeningUnplace: () => void;
  readonly onOpeningAskDelete: () => void;
  readonly onOpeningConfirmDelete: () => void;
  readonly onOpeningCancelDelete: () => void;
  readonly onEntityPick: (event: CustomEvent<string>) => void;
  readonly onToggleEntityPicker: () => void;
  readonly onItemField: (event: Event) => void;
  readonly onItemShape: (event: Event) => void;
  readonly onRadarAddTarget: (event: Event) => void;
  readonly onRadarTargetChange: (event: Event) => void;
  readonly onRadarTargetRemove: (event: Event) => void;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
}

function unplacedOpeningsFor(house: House, current: Opening): readonly Opening[] {
  const unplaced = house.openings.filter((o) => o.id !== current.id && !o.place);
  if (unplaced.length === 0) return [];
  const sameArea = current.area ? unplaced.filter((o) => o.area === current.area) : [];
  const rest = current.area ? unplaced.filter((o) => o.area !== current.area) : unplaced;
  return [...sameArea, ...rest];
}

function renderUnplacedOpeningPicker(
  candidates: readonly Opening[],
  areas: readonly AreaInfo[],
  texts: AreasTexts,
  cb: InspectorCallbacks,
): TemplateResult | typeof nothing {
  if (candidates.length === 0) return nothing;
  return html`
    <div class="block pick-block">
      <div class="block-title">${texts.ed_which_opening}</div>
      <div class="pick-list">
        ${candidates.map(
          (cand) => html`
            <button
              class="pick-btn"
              data-existing=${cand.id}
              @click=${cb.onOpeningPickExisting}
            >
              <strong>${openingDisplayName(cand, areas, texts)}</strong>
              <small>${[cand.contact, cand.shutter].filter(Boolean).join(" · ")}</small>
            </button>
          `,
        )}
        <button class="pick-btn muted" @click=${cb.onOpeningKeepNew}>
          <strong>${texts.ed_new_opening_option}</strong>
        </button>
      </div>
    </div>
  `;
}

function renderOpeningSwingControls(
  opening: Opening,
  texts: AreasTexts,
  cb: InspectorCallbacks,
): TemplateResult | typeof nothing {
  if (opening.kind === "garage" || opening.kind === "passage") return nothing;
  return html`
    <div class="row">
      <div class="grow">${texts.sashes}</div>
      <span class="seg">
        <button aria-pressed=${!opening.is_double} data-toggle="double" data-val="0" @click=${cb.onOpeningToggle}>
          ${texts.sashes_one}
        </button>
        <button aria-pressed=${Boolean(opening.is_double)} data-toggle="double" data-val="1" @click=${cb.onOpeningToggle}>
          ${texts.sashes_two}
        </button>
      </span>
    </div>
    <div class="row">
      <div class="grow">${texts.opens}</div>
      <span class="seg">
        <button aria-pressed=${!opening.opens_outwards} data-toggle="outwards" data-val="0" @click=${cb.onOpeningToggle}>
          ${texts.opens_inwards}
        </button>
        <button aria-pressed=${Boolean(opening.opens_outwards)} data-toggle="outwards" data-val="1" @click=${cb.onOpeningToggle}>
          ${texts.opens_outwards}
        </button>
      </span>
    </div>
    <div class="row">
      <div class="grow">${texts.hinge}</div>
      <span class="seg">
        <button aria-pressed=${(opening.hinge ?? "left") === "left"} data-toggle="hinge" data-val="left" @click=${cb.onOpeningToggle}>
          ${texts.hinge_left}
        </button>
        <button aria-pressed=${opening.hinge === "right"} data-toggle="hinge" data-val="right" @click=${cb.onOpeningToggle}>
          ${texts.hinge_right}
        </button>
      </span>
    </div>
  `;
}

function renderOpeningSensorsBlock(
  house: House,
  opening: Opening,
  areas: readonly AreaInfo[],
  source: AreasHass | undefined,
  texts: AreasTexts,
  cb: InspectorCallbacks,
): TemplateResult | typeof nothing {
  if (opening.kind === "passage") return nothing;
  const contacts = listDomainEntities(source, ["binary_sensor"]);
  const shutters = listDomainEntities(source, ["cover"]);
  const alarmOn = house.plugins.includes("alarm");
  return html`
    <div class="block">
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
                  data-toggle="alarmed"
                  data-val=${opening.is_alarmed ? "0" : "1"}
                  @click=${cb.onOpeningToggle}
                ></button>
              </div>
            `
          : nothing
      }
    </div>
  `;
}

export function renderOpeningInspector(
  house: House,
  plan: Plan,
  areas: readonly AreaInfo[],
  opening: Opening,
  justPlaced: boolean,
  confirmDelete: boolean,
  source: AreasHass | undefined,
  texts: AreasTexts,
  cb: InspectorCallbacks,
): TemplateResult {
  const candidates = justPlaced ? unplacedOpeningsFor(house, opening) : [];
  const wall = opening.place ? plan.walls.find((w) => w.id === opening.place?.wall) : undefined;
  const maxW = wall ? Math.max(0.4, Math.min(6, wallLength(wall))) : 4;
  const widthM = opening.place?.width ?? 1;
  const kinds: readonly OpeningKind[] = ["window", "door", "garage", "passage"];

  return html`
    ${renderUnplacedOpeningPicker(candidates, areas, texts, cb)}

    <div class="block">
      <div class="row">
        <div class="grow">${texts.name}</div>
        <input
          class="field"
          type="text"
          aria-label=${texts.name}
          data-prop="name"
          .value=${opening.name ?? ""}
          @change=${cb.onOpeningField}
        />
      </div>
      <div class="row">
        <div class="grow">${texts.kind}</div>
        <select
          class="field"
          aria-label=${texts.kind}
          data-prop="kind"
          .value=${opening.kind}
          @change=${cb.onOpeningField}
        >
          ${kinds.map(
            (k) =>
              html`<option value=${k} ?selected=${k === opening.kind}>${texts[`kind_${k}`]}</option>`,
          )}
        </select>
      </div>
      <div class="row">
        <div class="grow">${texts.ed_width_m}</div>
        <input
          class="field num"
          type="number"
          min="0.3"
          max=${maxW.toFixed(2)}
          step="0.05"
          aria-label=${texts.ed_width_m}
          data-prop="width"
          .value=${widthM.toFixed(2)}
          @change=${cb.onOpeningField}
        />
      </div>
      ${renderOpeningSwingControls(opening, texts, cb)}
    </div>

    ${renderOpeningSensorsBlock(house, opening, areas, source, texts, cb)}

    <details class="custom-details">
      <summary>${texts.ed_customize}</summary>
      <div class="row">
        <div class="grow">${texts.ed_sill_m}</div>
        <input class="field num" type="number" min="0" max="2.5" step="0.05" data-prop="sill" .value=${String(opening.sill ?? OPENING_SIZES[opening.kind].sill)} @change=${cb.onOpeningField} />
      </div>
      <div class="row">
        <div class="grow">${texts.ed_height_m}</div>
        <input class="field num" type="number" min="0.3" max="3.5" step="0.05" data-prop="height" .value=${String(opening.height ?? OPENING_SIZES[opening.kind].height)} @change=${cb.onOpeningField} />
      </div>
    </details>

    <div class="action-row">
      <button class="lnk" @click=${cb.onOpeningUnplace}>
        <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_from_plan}
      </button>
      <button class="lnk del" @click=${cb.onOpeningAskDelete}>
        <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.delete_opening}
      </button>
    </div>
    ${
      confirmDelete
        ? html`
            <div class="banner warn-box" role="alert">
              <span>${formatText(texts.delete_opening_confirm, { name: openingDisplayName(opening, areas, texts) })}</span>
              <div class="banner-actions">
                <button class="btn-ghost" @click=${cb.onOpeningCancelDelete}>${texts.cancel}</button>
                <button class="btn-danger" @click=${cb.onOpeningConfirmDelete}>${texts.confirm_delete}</button>
              </div>
            </div>
          `
        : nothing
    }
  `;
}

function deviceHasCone(item: PlanItem): boolean {
  if (item.kind === "motion" || item.kind === "presence" || item.kind === "camera") return true;
  return item.kind === "light" && item.shape === "beam";
}

function renderDeviceCoverageBlock(
  item: PlanItem,
  texts: AreasTexts,
  cb: InspectorCallbacks,
): TemplateResult | typeof nothing {
  const defaults = ITEM_SIZES[item.kind];
  const hasCone = deviceHasCone(item);
  const hasReach = hasCone || item.kind === "bluetooth" || item.kind === "light";
  if (!hasReach) return nothing;
  const reach = item.reach ?? defaults.reach ?? DEFAULT_LIGHT_REACH;
  const angle = item.angle ?? defaults.angle ?? DEFAULT_LIGHT_ANGLE;
  const direction = item.direction ?? DEFAULT_LIGHT_DIRECTION;
  return html`
    <div class="block">
      <div class="row">
        <div class="grow">${texts.reach} (m)</div>
        <input class="field num" type="number" min="0.5" max="15" step="0.1" data-prop="reach" .value=${String(reach)} @change=${cb.onItemField} />
      </div>
      ${
        hasCone
          ? html`
              <div class="row">
                <div class="grow">${texts.beam_width} (°)</div>
                <input class="field num" type="number" min="15" max="175" step="1" data-prop="angle" .value=${String(angle)} @change=${cb.onItemField} />
              </div>
              <div class="row">
                <div class="grow">${texts.direction} (°)</div>
                <input class="field num" type="number" min="-180" max="180" step="1" data-prop="direction" .value=${String(direction)} @change=${cb.onItemField} />
              </div>
            `
          : nothing
      }
    </div>
  `;
}

/** Says that one switch turns on several lamps. */
function renderSameSwitch(
  house: House,
  { kind, entity }: PlanItem,
  texts: AreasTexts,
): TemplateResult | typeof nothing {
  const n = kind === "light" && entity ? lampsOf(house, entity).length - 1 : 0;
  if (n < 1) return nothing;
  return html`<small>${n === 1 ? texts.ed_same_switch_one : formatText(texts.ed_same_switch_many, { n })}</small>`;
}

export function renderDeviceInspector(
  house: House,
  plan: Plan,
  areas: readonly AreaInfo[],
  item: PlanItem,
  showPicker: boolean,
  linkNote: string,
  source: AreasHass | undefined,
  texts: AreasTexts,
  cb: InspectorCallbacks,
): TemplateResult {
  const hostAreaId = roomAt(plan, [item.x, item.y])?.area ?? null;
  const needPicker = !item.entity || showPicker;
  const defaults = ITEM_SIZES[item.kind];
  const shape: GlowShape = item.shape ?? "round";

  return html`
    ${
      needPicker
        ? html`
            <div class="block">
              <div class="block-title">
                ${texts.ed_which_device}
              </div>
              <rp-entity-picker
                .house=${house}
                .areas=${areas}
                .kind=${item.kind}
                .areaId=${hostAreaId}
                .selectedEntity=${item.entity}
                .source=${source}
                .texts=${texts}
                @entity-pick=${cb.onEntityPick}
              ></rp-entity-picker>
            </div>
          `
        : html`
            <div class="block">
              <div class="row">
                <div class="grow">
                  <strong>${entityFriendlyName(source, item.entity ?? "")}</strong>
                  <small>${item.entity}</small>
                  ${renderSameSwitch(house, item, texts)}
                </div>
                <button class="lnk" @click=${cb.onToggleEntityPicker}>
                  <rp-icon .path=${mdiSwapHorizontal}></rp-icon>${texts.ed_change_entity}
                </button>
              </div>
            </div>
          `
    }

    ${linkNote ? html`<p class="link-note">${linkNote}</p>` : nothing}

    ${
      item.kind === "light"
        ? html`
            <div class="block">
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
            </div>
          `
        : nothing
    }

    ${renderDeviceCoverageBlock(item, texts, cb)}

    <details class="custom-details">
      <summary>${texts.ed_customize}</summary>
      <div class="row">
        <div class="grow">${texts.ed_height_m}</div>
        <input class="field num" type="number" min="0" max="30" step="0.1" data-prop="height" .value=${String(item.height ?? defaults.height)} @change=${cb.onItemField} />
      </div>
      ${item.kind === "presence" ? renderRadarTargets(item, source, texts, cb) : nothing}
    </details>

    <div class="action-row">
      <button class="lnk" @click=${cb.onDuplicate}>
        <rp-icon .path=${mdiContentCopy}></rp-icon>${texts.ed_duplicate}
      </button>
      <button class="lnk del" @click=${cb.onDelete}>
        <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_from_plan}
      </button>
    </div>
  `;
}

function renderRadarTargets(
  item: PlanItem,
  source: AreasHass | undefined,
  texts: AreasTexts,
  cb: InspectorCallbacks,
): TemplateResult {
  const sensors = listDomainEntities(source, ["sensor"]);
  const targets = item.targets ?? [];
  return html`
    <div class="sub-block">
      <div class="block-title">${texts.ed_radar_targets}</div>
      ${targets.map(
        (pair, idx) => html`
          <div class="target-pair">
            <rp-entity-select
              data-idx=${idx}
              data-axis="x"
              .label=${texts.ed_radar_x}
              .value=${pair.x}
              .options=${sensors}
              .source=${source}
              .texts=${texts}
              @change=${cb.onRadarTargetChange}
            ></rp-entity-select>
            <rp-entity-select
              data-idx=${idx}
              data-axis="y"
              .label=${texts.ed_radar_y}
              .value=${pair.y}
              .options=${sensors}
              .source=${source}
              .texts=${texts}
              @change=${cb.onRadarTargetChange}
            ></rp-entity-select>
            <button class="lnk del" aria-label=${texts.ed_delete} data-idx=${idx} @click=${cb.onRadarTargetRemove}>
              <rp-icon .path=${mdiClose}></rp-icon>
            </button>
          </div>
        `,
      )}
      <rp-entity-select
        add
        .label=${texts.ed_radar_add_target}
        .options=${sensors}
        .source=${source}
        .texts=${texts}
        @change=${cb.onRadarAddTarget}
      ></rp-entity-select>
    </div>
  `;
}
