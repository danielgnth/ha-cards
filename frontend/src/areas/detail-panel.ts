import {
  mdiArrowLeftRight,
  mdiCalendarCheckOutline,
  mdiChevronLeft,
  mdiClose,
  mdiDoorClosed,
  mdiGarage,
  mdiHome,
  mdiHomeAssistant,
  mdiLeaf,
  mdiLightbulbOutline,
  mdiMapMarkerPlusOutline,
  mdiMotionSensor,
  mdiPlus,
  mdiRadiator,
  mdiTrashCanOutline,
  mdiWindowClosedVariant,
  mdiWindowShutter,
} from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type AreaInfo,
  DEFAULT_LIGHT_ANGLE,
  DEFAULT_LIGHT_DIRECTION,
  DEFAULT_LIGHT_REACH,
  type EntityStates,
  type GlowShape,
  type Hinge,
  type House,
  type Opening,
  type OpeningKind,
  type Plan,
  type PlanItem,
  type PlanRoom,
  roomAt,
  type ScheduleKind,
  sideLength,
} from "#domain";
import {
  type FloorplanSelection,
  isOpeningOpen,
  lightLiveState,
  resolveIcon,
  shutterClosedPercent,
} from "#floorplan";
import { buttonReset } from "#ui";
import { renderDeviceCard } from "./device-card";
import type { AreaRegistryUpdate } from "./gateway";
import {
  type AreasHass,
  type EntityOption,
  entityFriendlyName,
  listDomainEntities,
  listPresenceEntities,
} from "./hass";
import {
  moveLightArea,
  removeAreaGroup,
  removeLightFromPlan,
  removeOpening,
  removeRoomFromPlan,
  unplaceOpening,
  updateAreaGroup,
  updateAreaSettings,
  updateOpening,
  updatePlanItem,
  updateRoomInPlan,
} from "./house-edits";
import { collectTargetPresets, presetLabel } from "./schedule-logic";
import { areasStyles } from "./styles";
import { type AreasTexts, formatText, openingDisplayName } from "./texts";

/**
 * Displays and edits details of the currently selected area, group, opening, or light.
 */
@customElement("rp-areas-detail")
export class AreasDetailPanel extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: contents;
      }
      .back {
        justify-self: start;
        margin-bottom: -4px;
      }
      .section-gap {
        margin-top: 12px;
      }
      .group-chip-rm {
        display: inline-flex;
        align-items: center;
        margin-left: 2px;
        opacity: 0.75;
        --rp-icon-size: 14px;
      }
      .inline-add {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 8px;
      }
      .inline-add select {
        flex: 1;
        width: auto;
      }
      .summary-row {
        min-height: 36px;
      }
      .opening-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 16px;
        margin-top: 8px;
      }
      .confirm-box {
        margin-top: 10px;
      }
      .btn-danger {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 32px;
        padding: 0 12px;
        border-radius: 16px;
        background: var(--ba-danger);
        color: #ffffff;
        font-size: 13px;
        font-weight: 500;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  @property({ attribute: false }) planId = "";
  @property({ attribute: false }) selected!: FloorplanSelection;
  @property({ attribute: false }) mode: "live" | "edit" = "live";
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) source?: AreasHass;
  @property({ type: Boolean }) hasOccupancy = false;

  @state() private confirmingDeleteOpening = false;

  private editingText = false;
  private groupNameBeforeEdit?: string;

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.editingText) this.endTextEdit();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has("selected")) {
      this.confirmingDeleteOpening = false;
      if (this.editingText) this.endTextEdit();
    }
  }

  private get plan(): Plan | undefined {
    return this.house.plans.find(({ id }) => id === this.planId);
  }

  protected override render(): TemplateResult | typeof nothing {
    const { selected } = this;
    if (selected.kind === "area") return this.renderArea(selected.id, selected.roomId);
    if (selected.kind === "group") return this.renderGroup(selected.id);
    if (selected.kind === "opening") return this.renderOpening(selected.id);
    return this.renderLight(selected.entity);
  }

  private renderBack(): TemplateResult {
    return html`
      <button class="lnk back" @click=${this.goBack}>
        <rp-icon .path=${mdiChevronLeft}></rp-icon>${this.texts.all_areas}
      </button>
    `;
  }

  private renderEntitySelect(
    label: string,
    value: string | null | undefined,
    options: readonly EntityOption[],
    fieldKey: string,
    onChange: (event: Event) => void,
  ): TemplateResult {
    const hasCurrent = value && !options.some((o) => o.id === value);
    return html`
      <div class="row">
        <div class="grow">${label}</div>
        <select
          class="field"
          aria-label=${label}
          data-field=${fieldKey}
          .value=${value ?? ""}
          @change=${onChange}
        >
          <option value="">${this.texts.none}</option>
          ${hasCurrent ? html`<option value=${value} ?selected=${true}>${entityFriendlyName(this.source, value)}</option>` : nothing}
          ${options.map(
            (opt) =>
              html`<option value=${opt.id} ?selected=${opt.id === value}>${opt.name}</option>`,
          )}
        </select>
      </div>
    `;
  }

  private renderArea(areaId: string, roomId?: string): TemplateResult {
    const { house } = this;
    const area = this.areas.find((a) => a.id === areaId);
    const settings = house.areas[areaId] ?? {};
    const plugins = house.plugins;
    const plan = this.plan;
    const room = roomId
      ? plan?.rooms.find((r) => r.id === roomId)
      : plan?.rooms.find((r) => r.area === areaId);

    return html`
      <div class="col">
        ${this.renderBack()}
        ${this.renderAreaSensorsCard(areaId, area, settings, room, plan)}
        ${plugins.includes("heating") ? this.renderAreaHeatingCard(settings) : nothing}
        ${plugins.includes("in_use") ? this.renderAreaInUseCard(areaId, settings) : nothing}
        ${renderDeviceCard(this.source, this.states, areaId, false, this.texts)}
      </div>

      <div class="col">
        ${plugins.includes("lights") ? this.renderAreaLightsCard(areaId) : nothing}
        ${plugins.includes("openings") ? this.renderAreaOpeningsCard(areaId) : nothing}
        ${plugins.includes("presence") ? this.renderAreaPresenceCard(settings) : nothing}
        ${this.mode === "edit" && room ? this.renderRoomEditCard(room) : nothing}
      </div>
    `;
  }

  private renderAreaSensorsCard(
    areaId: string,
    area: AreaInfo | undefined,
    settings: NonNullable<House["areas"][string]>,
    room: PlanRoom | undefined,
    plan: Plan | undefined,
  ): TemplateResult {
    const { house, texts, source } = this;
    const tempOptions = listDomainEntities(source, ["sensor"], ["temperature"]);
    const humOptions = listDomainEntities(source, ["sensor"], ["humidity"]);
    const occOptions = this.hasOccupancy
      ? listDomainEntities(source, ["binary_sensor"], ["occupancy", "motion", "presence"])
      : [];
    return html`
      <div class="card">
        <h2>
          <rp-icon .path=${resolveIcon(area?.icon, mdiHome)}></rp-icon>
          ${area?.name ?? areaId}
          <small>${room?.is_outdoors ? texts.view_outdoors : (plan?.name ?? "")}</small>
        </h2>
        <div class="section-gap">
          <h3>
            <rp-icon .path=${mdiHomeAssistant}></rp-icon>
            ${texts.sensors}
            <span>${texts.home_assistant}</span>
          </h3>
          ${this.renderEntitySelect(
            texts.temperature,
            area?.temperature,
            tempOptions,
            "temperature_entity_id",
            this.onAreaRegistryChange,
          )}
          ${this.renderEntitySelect(
            texts.humidity,
            area?.humidity,
            humOptions,
            "humidity_entity_id",
            this.onAreaRegistryChange,
          )}
          ${
            this.hasOccupancy
              ? this.renderEntitySelect(
                  texts.occupancy,
                  area?.occupancy,
                  occOptions,
                  "occupancy_entity_id",
                  this.onAreaRegistryChange,
                )
              : nothing
          }
          <p class="note">${texts.sensors_note}</p>
        </div>
        ${
          !this.hasOccupancy && house.plugins.includes("presence")
            ? html`
                <div class="section-gap">
                  <h3>
                    <rp-icon .path=${mdiMotionSensor}></rp-icon>
                    ${texts.presence_title}
                  </h3>
                  ${this.renderPresenceSensorsEditor(settings)}
                </div>
              `
            : nothing
        }
        <button class="lnk" data-area=${areaId} @click=${this.suggestArea}>
          <rp-icon .path=${mdiPlus}></rp-icon>${texts.fill_from_area}
        </button>
      </div>
    `;
  }

  private renderAreaHeatingCard(settings: NonNullable<House["areas"][string]>): TemplateResult {
    const { texts, source, house } = this;
    const climateOptions = listDomainEntities(source, ["climate"]);
    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiRadiator}></rp-icon>${texts.heating}</h3>
        ${this.renderEntitySelect(
          texts.thermostat,
          settings.heating?.climate,
          climateOptions,
          "climate",
          this.onHeatingChange,
        )}
        ${
          house.plugins.includes("schedules")
            ? html`
                <button class="lnk" data-schedule-kind="heating" @click=${this.openSchedule}>
                  <rp-icon .path=${mdiCalendarCheckOutline}></rp-icon>${texts.open_heating_schedule}
                </button>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderAreaInUseCard(
    targetId: string,
    settings: NonNullable<House["areas"][string]>,
  ): TemplateResult {
    const { texts, house } = this;
    const presets = collectTargetPresets(
      house,
      targetId,
      this.source,
      settings.in_use?.heating ? [settings.in_use.heating] : [],
    );
    const shutters = settings.in_use?.shutters;
    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiLeaf}></rp-icon>${texts.in_use_title}</h3>
        <div class="row">
          <div class="grow">${texts.in_use_heating}</div>
          <select
            class="field"
            aria-label=${texts.in_use_heating}
            data-target=${targetId}
            .value=${settings.in_use?.heating ?? ""}
            @change=${this.onInUseHeating}
          >
            <option value="">${texts.in_use_keep}</option>
            ${presets.map(
              (preset) => html`
                <option value=${preset} ?selected=${settings.in_use?.heating === preset}>
                  ${presetLabel(preset, texts)}
                </option>
              `,
            )}
          </select>
        </div>
        <div class="row">
          <div class="grow">${texts.in_use_shutters}</div>
          <select
            class="field"
            aria-label=${texts.in_use_shutters}
            data-target=${targetId}
            .value=${shutters !== undefined ? String(shutters) : ""}
            @change=${this.onInUseShuttersSelect}
          >
            <option value="">${texts.in_use_keep}</option>
            <option value="0" ?selected=${shutters === 0}>${texts.sched_shutter_closed}</option>
            <option value="50" ?selected=${shutters === 50}>50%</option>
            <option value="100" ?selected=${shutters === 100}>${texts.sched_shutter_open}</option>
            ${
              shutters !== undefined && shutters !== 0 && shutters !== 50 && shutters !== 100
                ? html`<option value=${shutters} ?selected=${true}>${shutters}%</option>`
                : nothing
            }
          </select>
        </div>
        ${
          shutters !== undefined
            ? html`
                <div class="row">
                  <div class="grow"><small>${shutters}%</small></div>
                  <input
                    class="field"
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    aria-label=${texts.in_use_shutters}
                    data-target=${targetId}
                    .value=${String(shutters)}
                    @input=${this.onInUseShutters}
                  />
                </div>
              `
            : nothing
        }
        ${
          house.plugins.includes("schedules")
            ? html`
                <button class="lnk" data-schedule-kind="in_use" @click=${this.openSchedule}>
                  <rp-icon .path=${mdiCalendarCheckOutline}></rp-icon>${texts.in_use_open_schedule}
                </button>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderAreaLightsCard(areaId: string): TemplateResult {
    const { house, texts, states, source } = this;
    const areaLights = this.lightsOfArea(areaId);
    const placedEntities = new Set(house.plans.flatMap((p) => p.items.map((i) => i.entity)));
    const lightOptions = listDomainEntities(source, ["light", "switch"]);
    const unaddedLights = lightOptions.filter(
      (opt) => !areaLights.some((l) => l.entity === opt.id),
    );
    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiLightbulbOutline}></rp-icon>${texts.lights}</h3>
        ${
          areaLights.length === 0
            ? html`<p class="note">${texts.no_lights}</p>`
            : areaLights.map((light) => {
                const live = lightLiveState(light.entity, states);
                const isPlaced = placedEntities.has(light.entity);
                const name = light.name ?? entityFriendlyName(source, light.entity);
                return html`
                  <div class="row" style=${live.isOn ? `--row-color:${live.color}` : ""}>
                    <rp-icon class="row-icon" .path=${resolveIcon(light.icon, mdiLightbulbOutline)}></rp-icon>
                    <div class="grow">
                      <strong>${name}</strong>
                      <small>${live.isOn ? texts.light_on : texts.light_off}</small>
                    </div>
                    ${
                      isPlaced
                        ? html`
                            <button class="lnk" data-light=${light.entity} @click=${this.showLight}>
                              ${texts.show}
                            </button>
                          `
                        : html`
                            <button
                              class="lnk"
                              data-light=${light.entity}
                              data-area=${areaId}
                              @click=${this.placeLight}
                            >
                              <rp-icon .path=${mdiMapMarkerPlusOutline}></rp-icon>${texts.place}
                            </button>
                          `
                    }
                  </div>
                `;
              })
        }
        ${
          unaddedLights.length > 0
            ? html`
                <div class="inline-add">
                  <select
                    class="field"
                    aria-label=${texts.add_light_or_switch}
                    @change=${this.addAreaLight}
                  >
                    <option value="">+ ${texts.add_light_or_switch}</option>
                    ${unaddedLights.map((opt) => html`<option value=${opt.id}>${opt.name}</option>`)}
                  </select>
                </div>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderAreaOpeningsCard(areaId: string): TemplateResult {
    const { house, texts } = this;
    const areaOpenings = house.openings.filter((o) => o.area === areaId && o.kind !== "passage");
    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiWindowClosedVariant}></rp-icon>${texts.openings}</h3>
        ${
          areaOpenings.length === 0
            ? html`<p class="note">${texts.no_openings}</p>`
            : areaOpenings.map((opening) => this.renderAreaOpeningRow(opening))
        }
      </div>
    `;
  }

  private renderAreaOpeningRow(opening: Opening): TemplateResult {
    const { states, texts } = this;
    const open = isOpeningOpen(opening, states);
    const closedPct = shutterClosedPercent(opening, states);
    const summary = formatOpeningSummary(opening, open, closedPct, texts);
    const placedRooms = new Set(this.house.plans.flatMap((p) => p.rooms.map((r) => r.id)));
    const isPlaced = Boolean(opening.place && placedRooms.has(opening.place.room));
    return html`
      <div class="row" style=${open ? "--row-color:var(--ba-warn)" : ""}>
        <rp-icon class="row-icon" .path=${openingIcon(opening.kind)}></rp-icon>
        <div class="grow">
          <strong>${openingDisplayName(opening, this.areas, texts)}</strong>
          ${summary ? html`<small>${summary}</small>` : nothing}
        </div>
        ${
          !isPlaced
            ? html`
                <button class="lnk" data-opening=${opening.id} @click=${this.placeOpening}>
                  <rp-icon .path=${mdiMapMarkerPlusOutline}></rp-icon>${texts.place}
                </button>
              `
            : nothing
        }
        <button class="lnk" data-opening=${opening.id} @click=${this.showOpening}>
          ${texts.show}
        </button>
      </div>
    `;
  }

  private renderPresenceSensorsEditor(
    settings: NonNullable<House["areas"][string]>,
  ): TemplateResult {
    const { texts, source } = this;
    const selected = settings.presence?.sensors ?? [];
    const available = listPresenceEntities(source).filter((opt) => !selected.includes(opt.id));
    return html`
      ${
        selected.length > 0
          ? html`
              <div class="chips">
                ${selected.map(
                  (entity) => html`
                    <span class="chip" aria-pressed="true">
                      <span>${entityFriendlyName(source, entity)}</span>
                      <button
                        class="group-chip-rm"
                        aria-label=${texts.confirm_remove}
                        data-presence-sensor=${entity}
                        @click=${this.removePresenceSensor}
                      >
                        <rp-icon .path=${mdiClose}></rp-icon>
                      </button>
                    </span>
                  `,
                )}
              </div>
            `
          : nothing
      }
      ${
        available.length > 0
          ? html`
              <div class="inline-add">
                <select
                  class="field"
                  aria-label=${texts.presence_sensors}
                  data-presence-add="1"
                  @change=${this.addPresenceSensor}
                >
                  <option value="">+ ${texts.presence_add_sensor}</option>
                  ${available.map((opt) => html`<option value=${opt.id}>${opt.name}</option>`)}
                </select>
              </div>
            `
          : nothing
      }
      <p class="note">${texts.presence_extra_note}</p>
    `;
  }

  private renderAreaPresenceCard(settings: NonNullable<House["areas"][string]>): TemplateResult {
    const { texts } = this;
    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiMotionSensor}></rp-icon>${texts.presence_title}</h3>
        ${this.hasOccupancy ? this.renderPresenceSensorsEditor(settings) : nothing}
        <div class="row">
          <div class="grow">${texts.clear_after}</div>
          <input
            class="field"
            type="number"
            min="0"
            max="120"
            aria-label=${texts.clear_after}
            .value=${String(settings.presence?.clear_after ?? 5)}
            @focus=${this.onTextFocus}
            @input=${this.onClearAfterInput}
            @blur=${this.onTextBlur}
          />
        </div>
      </div>
    `;
  }

  private renderRoomEditCard(room: PlanRoom): TemplateResult {
    const { texts } = this;
    return html`
      <div class="card">
        <div class="row">
          <div class="grow">${texts.room_area}</div>
          <select
            class="field"
            aria-label=${texts.room_area}
            data-room=${room.id}
            .value=${room.area}
            @change=${this.onRoomAreaChange}
          >
            ${this.areas.map(
              (a) => html`<option value=${a.id} ?selected=${a.id === room.area}>${a.name}</option>`,
            )}
          </select>
        </div>
        <div class="row">
          <div class="grow">${texts.room_outdoors}</div>
          <button
            class="sw"
            role="switch"
            aria-label=${texts.room_outdoors}
            aria-checked=${room.is_outdoors}
            data-room=${room.id}
            @click=${this.onRoomOutdoorsToggle}
          ></button>
        </div>
        <button class="lnk del" data-room=${room.id} @click=${this.onRemoveRoom}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_room}
        </button>
      </div>
    `;
  }

  private renderGroup(groupId: string): TemplateResult | typeof nothing {
    const { house, texts, states, source } = this;
    const group = house.groups.find((g) => g.id === groupId);
    if (!group) return nothing;
    const areasById = new Map(this.areas.map((a) => [a.id, a]));
    const available = this.areas.filter((a) => !group.areas.includes(a.id));
    const deviceCard = renderDeviceCard(source, states, group.id, true, texts);

    return html`
      <div class="col">
        ${this.renderBack()}
        <div class="card">
          <h2>
            <rp-icon .path=${resolveIcon(group.icon, mdiHome)}></rp-icon>
            ${group.name}
            <small>${texts.group_badge}</small>
          </h2>
          <div class="row section-gap">
            <div class="grow">${texts.name}</div>
            <input
              class="field"
              type="text"
              aria-label=${texts.name}
              .value=${group.name}
              @focus=${this.onGroupNameFocus}
              @input=${this.onGroupNameInput}
              @blur=${this.onGroupNameBlur}
            />
          </div>
          <div class="section-gap">
            <h3>${texts.group_consists_of}</h3>
            ${
              group.areas.length === 0
                ? html`<p class="note">${texts.group_empty_note}</p>`
                : html`
                    <div class="chips">
                      ${group.areas.map((id) => {
                        const area = areasById.get(id);
                        return html`
                          <span class="chip" aria-pressed="true">
                            <button data-area=${id} @click=${this.showArea}>
                              ${area?.name ?? id}
                            </button>
                            <button
                              class="group-chip-rm"
                              aria-label=${texts.remove_from_plan}
                              data-area=${id}
                              @click=${this.removeGroupMember}
                            >
                              <rp-icon .path=${mdiClose}></rp-icon>
                            </button>
                          </span>
                        `;
                      })}
                    </div>
                  `
            }
            ${
              available.length > 0
                ? html`
                    <div class="inline-add">
                      <select
                        class="field"
                        aria-label=${texts.group_add_area}
                        @change=${this.addGroupMember}
                      >
                        <option value="">+ ${texts.group_add_area}</option>
                        ${available.map((a) => html`<option value=${a.id}>${a.name}</option>`)}
                      </select>
                    </div>
                  `
                : nothing
            }
          </div>
          <p class="note">${texts.group_note}</p>
          <button class="lnk del" @click=${this.deleteGroup}>
            <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.group_delete}
          </button>
        </div>
      </div>

      ${
        deviceCard !== nothing || house.plugins.includes("in_use")
          ? html`
              <div class="col">
                ${deviceCard}
                ${
                  house.plugins.includes("in_use")
                    ? this.renderAreaInUseCard(group.id, house.areas[group.id] ?? {})
                    : nothing
                }
              </div>
            `
          : nothing
      }
    `;
  }

  private renderOpening(openingId: string): TemplateResult | typeof nothing {
    const { house, texts, source } = this;
    const opening = house.openings.find((o) => o.id === openingId);
    if (!opening) return nothing;

    const area = this.areas.find((a) => a.id === opening.area);
    const alarmOn = house.plugins.includes("alarm");
    const contactOptions = listDomainEntities(source, ["binary_sensor"]);
    const shutterOptions = listDomainEntities(source, ["cover"]);
    const kinds: readonly OpeningKind[] = ["window", "door", "garage", "passage"];

    return html`
      <div class="col">
        ${this.renderBack()}
        <div class="card">
          <h2>
            <rp-icon .path=${openingIcon(opening.kind)}></rp-icon>
            ${openingDisplayName(opening, this.areas, texts)}
            <small>${area?.name ?? opening.area}</small>
          </h2>
          <div class="section-gap">
            <div class="row">
              <div class="grow">${texts.name}</div>
              <input
                class="field"
                type="text"
                aria-label=${texts.name}
                .value=${opening.name ?? ""}
                @focus=${this.onTextFocus}
                @input=${this.onOpeningNameInput}
                @blur=${this.onOpeningNameBlur}
              />
            </div>
            <div class="row">
              <div class="grow">${texts.kind}</div>
              <select
                class="field"
                aria-label=${texts.kind}
                .value=${opening.kind}
                @change=${this.onOpeningKind}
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
                ? html`
                    ${this.renderEntitySelect(
                      texts.contact,
                      opening.contact,
                      contactOptions,
                      "contact",
                      this.onOpeningEntity,
                    )}
                    ${this.renderEntitySelect(
                      texts.shutter,
                      opening.shutter,
                      shutterOptions,
                      "shutter",
                      this.onOpeningEntity,
                    )}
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
                                @click=${this.onOpeningAlarmToggle}
                              ></button>
                            </div>
                          `
                        : nothing
                    }
                  `
                : nothing
            }
          </div>
        </div>
        ${this.renderOpeningSizeCard(opening)}
      </div>

      <div class="col">${this.renderOpeningNowCard(opening)}</div>
    `;
  }

  private openingMaxWidth(opening: Opening): number {
    const place = opening.place;
    if (!place) return 6;
    for (const plan of this.house.plans) {
      const room = plan.rooms.find((r) => r.id === place.room);
      if (room) return Math.min(6, Math.max(0.5, sideLength(room, place.side)));
    }
    return 6;
  }

  private renderOpeningSizeCard(opening: Opening): TemplateResult {
    const { texts } = this;
    const maxWidth = this.openingMaxWidth(opening);
    const minWidth = Math.min(1, maxWidth);
    const widthCells = Math.min(opening.place?.width ?? 2, maxWidth);
    return html`
      <div class="card">
        <h3><rp-icon .path=${mdiArrowLeftRight}></rp-icon>${texts.size_and_opening}</h3>
        <div class="row">
          <div class="grow">
            ${texts.width}
            <small>${(widthCells / 2).toFixed(2)} m</small>
          </div>
          <input
            class="field"
            type="range"
            min=${String(minWidth)}
            max=${String(maxWidth)}
            step="0.2"
            aria-label=${texts.width}
            .value=${String(widthCells)}
            @input=${this.onOpeningWidth}
          />
        </div>
        ${
          opening.kind !== "garage" && opening.kind !== "passage"
            ? html`
                <div class="row">
                  <div class="grow">${texts.sashes}</div>
                  <span class="seg">
                    <button
                      aria-pressed=${!opening.is_double}
                      data-double="0"
                      @click=${this.onOpeningDouble}
                    >
                      ${texts.sashes_one}
                    </button>
                    <button
                      aria-pressed=${Boolean(opening.is_double)}
                      data-double="1"
                      @click=${this.onOpeningDouble}
                    >
                      ${texts.sashes_two}
                    </button>
                  </span>
                </div>
                <div class="row">
                  <div class="grow">${texts.opens}</div>
                  <span class="seg">
                    <button
                      aria-pressed=${!opening.opens_outwards}
                      data-out="0"
                      @click=${this.onOpeningOutwards}
                    >
                      ${texts.opens_inwards}
                    </button>
                    <button
                      aria-pressed=${Boolean(opening.opens_outwards)}
                      data-out="1"
                      @click=${this.onOpeningOutwards}
                    >
                      ${texts.opens_outwards}
                    </button>
                  </span>
                </div>
                <div class="row">
                  <div class="grow">${texts.hinge}</div>
                  <span class="seg">
                    <button
                      aria-pressed=${(opening.hinge ?? "left") === "left"}
                      data-hinge="left"
                      @click=${this.onOpeningHinge}
                    >
                      ${texts.hinge_left}
                    </button>
                    <button
                      aria-pressed=${opening.hinge === "right"}
                      data-hinge="right"
                      @click=${this.onOpeningHinge}
                    >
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

  private isOpeningPlaced(opening: Opening): boolean {
    if (!opening.place) return false;
    const roomId = opening.place.room;
    return this.house.plans.some((p) => p.rooms.some((r) => r.id === roomId));
  }

  private renderOpeningActions(opening: Opening): TemplateResult {
    const { texts } = this;
    const placed = this.isOpeningPlaced(opening);
    return html`
      <div class="opening-actions">
        ${
          placed
            ? html`
                <button class="lnk" @click=${this.onUnplaceOpening}>
                  <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_from_plan}
                </button>
              `
            : nothing
        }
        <button class="lnk del" @click=${this.askDeleteOpening}>
          <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.delete_opening}
        </button>
      </div>
      ${
        this.confirmingDeleteOpening
          ? html`
              <div class="banner warn-box confirm-box" role="alert">
                <span>
                  ${formatText(texts.delete_opening_confirm, {
                    name: openingDisplayName(opening, this.areas, texts),
                  })}
                </span>
                <div class="banner-actions">
                  <button class="btn-ghost" @click=${this.cancelDeleteOpening}>
                    ${texts.cancel}
                  </button>
                  <button class="btn-danger" @click=${this.confirmDeleteOpening}>
                    ${texts.confirm_delete}
                  </button>
                </div>
              </div>
            `
          : nothing
      }
    `;
  }

  private renderOpeningNowCard(opening: Opening): TemplateResult {
    const { states, texts } = this;
    if (opening.kind === "passage") {
      return html`<div class="card">${this.renderOpeningActions(opening)}</div>`;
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
                    @change=${this.onShutterLiveSlide}
                  />
                </div>
              `
            : nothing
        }
        ${this.renderOpeningActions(opening)}
      </div>
    `;
  }

  private renderLight(entity: string): TemplateResult | typeof nothing {
    const { house, texts, source } = this;
    const plan = this.plan;
    const item = plan?.items.find((i) => i.entity === entity);
    if (!item || !plan) return nothing;

    const hostRoom = roomAt(plan, [item.x, item.y]);
    const currentAreaId =
      Object.entries(house.areas).find(([, s]) =>
        s?.lights?.some((l) => l.entity === entity),
      )?.[0] ??
      hostRoom?.area ??
      "";
    const areaName = this.areas.find((a) => a.id === currentAreaId)?.name ?? currentAreaId;
    const name = entityFriendlyName(source, entity);
    const shape: GlowShape = item.shape ?? "round";
    const reach = item.reach ?? DEFAULT_LIGHT_REACH;
    const angle = item.angle ?? DEFAULT_LIGHT_ANGLE;
    const direction = item.direction ?? DEFAULT_LIGHT_DIRECTION;

    return html`
      <div class="col">
        ${this.renderBack()}
        <div class="card">
          <h2>
            <rp-icon .path=${mdiLightbulbOutline}></rp-icon>
            ${name}
            <small>${areaName}</small>
          </h2>
          <div class="section-gap">
            <div class="row">
              <div class="grow">${texts.area_label}</div>
              <select
                class="field"
                aria-label=${texts.area_label}
                .value=${currentAreaId}
                @change=${this.onLightAreaChange}
              >
                <option value="">${texts.none}</option>
                ${this.areas.map(
                  (a) =>
                    html`<option value=${a.id} ?selected=${a.id === currentAreaId}>${a.name}</option>`,
                )}
              </select>
            </div>
          </div>
          <p class="note">${texts.light_area_note}</p>
        </div>
      </div>

      <div class="col">
        <div class="card">
          <h3><rp-icon .path=${mdiLightbulbOutline}></rp-icon>${texts.how_it_shines}</h3>
          <div class="row">
            <div class="grow">${texts.shape}</div>
            <span class="seg">
              <button
                aria-pressed=${shape === "round"}
                data-shape="round"
                @click=${this.onLightShape}
              >
                ${texts.shape_round}
              </button>
              <button
                aria-pressed=${shape === "beam"}
                data-shape="beam"
                @click=${this.onLightShape}
              >
                ${texts.shape_beam}
              </button>
            </span>
          </div>
          <div class="row">
            <div class="grow">${texts.reach}</div>
            <input
              class="field"
              type="range"
              min="2"
              max="16"
              step="0.5"
              aria-label=${texts.reach}
              data-prop="reach"
              .value=${String(reach)}
              @input=${this.onLightSlider}
            />
          </div>
          ${
            shape === "beam"
              ? html`
                  <div class="row">
                    <div class="grow">${texts.beam_width}</div>
                    <input
                      class="field"
                      type="range"
                      min="20"
                      max="170"
                      step="5"
                      aria-label=${texts.beam_width}
                      data-prop="angle"
                      .value=${String(angle)}
                      @input=${this.onLightSlider}
                    />
                  </div>
                  <div class="row">
                    <div class="grow">${texts.direction}</div>
                    <input
                      class="field"
                      type="range"
                      min="-180"
                      max="180"
                      step="5"
                      aria-label=${texts.direction}
                      data-prop="direction"
                      .value=${String(direction)}
                      @input=${this.onLightSlider}
                    />
                  </div>
                `
              : nothing
          }
          <button class="lnk del" @click=${this.onRemoveLight}>
            <rp-icon .path=${mdiTrashCanOutline}></rp-icon>${texts.remove_from_plan}
          </button>
        </div>
      </div>
    `;
  }

  private lightsOfArea(
    areaId: string,
  ): readonly { readonly entity: string; readonly name?: string; readonly icon?: string }[] {
    const known = new Map<
      string,
      { readonly entity: string; readonly name?: string; readonly icon?: string }
    >();
    for (const light of this.house.areas[areaId]?.lights ?? []) {
      known.set(light.entity, light);
    }
    for (const plan of this.house.plans) {
      for (const item of plan.items) {
        if (!known.has(item.entity) && roomAt(plan, [item.x, item.y])?.area === areaId) {
          known.set(item.entity, { entity: item.entity });
        }
      }
    }
    return [...known.values()];
  }

  private emitHouse(house: House): void {
    this.dispatchEvent(new CustomEvent<House>("house-edit", { detail: house }));
  }

  private emitHouseUpdate(house: House): void {
    this.dispatchEvent(new CustomEvent<House>("house-edit-update", { detail: house }));
  }

  private beginTextEdit(): void {
    if (this.editingText) return;
    this.editingText = true;
    this.dispatchEvent(new CustomEvent("edit-begin"));
  }

  private endTextEdit(): void {
    if (!this.editingText) return;
    this.editingText = false;
    this.groupNameBeforeEdit = undefined;
    this.dispatchEvent(new CustomEvent("edit-end"));
  }

  private onTextFocus(): void {
    this.beginTextEdit();
  }

  private onTextBlur(): void {
    this.endTextEdit();
  }

  private goBack(): void {
    this.dispatchEvent(new CustomEvent("select-item", { detail: undefined }));
  }

  private showArea(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["area"];
    if (id)
      this.dispatchEvent(
        new CustomEvent<FloorplanSelection>("select-item", { detail: { kind: "area", id } }),
      );
  }

  private showLight(event: Event): void {
    const entity = (event.currentTarget as HTMLElement).dataset["light"];
    if (entity) {
      this.dispatchEvent(
        new CustomEvent<FloorplanSelection>("select-item", { detail: { kind: "light", entity } }),
      );
    }
  }

  private showOpening(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["opening"];
    if (id) {
      this.dispatchEvent(
        new CustomEvent<FloorplanSelection>("select-item", { detail: { kind: "opening", id } }),
      );
    }
  }

  private placeOpening(event: Event): void {
    const openingId = (event.currentTarget as HTMLElement).dataset["opening"];
    if (openingId) {
      this.dispatchEvent(new CustomEvent("place-opening", { detail: { openingId } }));
    }
  }

  private placeLight(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const entity = el.dataset["light"];
    const areaId = el.dataset["area"];
    if (entity && areaId) {
      this.dispatchEvent(new CustomEvent("place-light", { detail: { entity, areaId } }));
    }
  }

  private suggestArea(event: Event): void {
    const areaId = (event.currentTarget as HTMLElement).dataset["area"];
    if (areaId) this.dispatchEvent(new CustomEvent("suggest-area", { detail: areaId }));
  }

  private onAreaRegistryChange(event: Event): void {
    if (this.selected.kind !== "area") return;
    const select = event.currentTarget as HTMLSelectElement;
    const field = select.dataset["field"] as keyof AreaRegistryUpdate | undefined;
    if (!field || (field === "occupancy_entity_id" && !this.hasOccupancy)) return;
    const changes: AreaRegistryUpdate = { [field]: select.value || null };
    this.dispatchEvent(
      new CustomEvent("area-registry-update", { detail: { areaId: this.selected.id, changes } }),
    );
  }

  private addPresenceSensor(event: Event): void {
    if (this.selected.kind !== "area") return;
    const select = event.currentTarget as HTMLSelectElement;
    const entity = select.value;
    if (!entity) return;
    select.value = "";
    const prev = this.house.areas[this.selected.id]?.presence ?? {};
    const sensors = prev.sensors ?? [];
    if (sensors.includes(entity)) return;
    this.emitHouse(
      updateAreaSettings(this.house, this.selected.id, {
        presence: { ...prev, sensors: [...sensors, entity] },
      }),
    );
  }

  private removePresenceSensor(event: Event): void {
    if (this.selected.kind !== "area") return;
    const entity = (event.currentTarget as HTMLElement).dataset["presenceSensor"];
    if (!entity) return;
    const prev = this.house.areas[this.selected.id]?.presence ?? {};
    const sensors = (prev.sensors ?? []).filter((id) => id !== entity);
    const nextPresence =
      sensors.length > 0
        ? { ...prev, sensors }
        : prev.clear_after !== undefined
          ? { clear_after: prev.clear_after }
          : undefined;
    this.emitHouse(updateAreaSettings(this.house, this.selected.id, { presence: nextPresence }));
  }

  private onHeatingChange(event: Event): void {
    if (this.selected.kind !== "area") return;
    const climate = (event.currentTarget as HTMLSelectElement).value || undefined;
    this.emitHouse(
      updateAreaSettings(this.house, this.selected.id, {
        heating: climate ? { climate } : undefined,
      }),
    );
  }

  private openSchedule(event: Event): void {
    const kind = (event.currentTarget as HTMLElement).dataset["scheduleKind"] as
      | ScheduleKind
      | undefined;
    if (kind) {
      this.dispatchEvent(new CustomEvent<ScheduleKind>("open-schedule", { detail: kind }));
    }
  }

  private onInUseHeating(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    const targetId = select.dataset["target"];
    if (!targetId) return;
    const prev = this.house.areas[targetId]?.in_use ?? {};
    const heating = select.value || undefined;
    const next = { ...prev, ...(heating ? { heating } : {}) };
    if (!heating) delete (next as { heating?: string }).heating;
    const cleaned = next.heating === undefined && next.shutters === undefined ? undefined : next;
    this.emitHouse(updateAreaSettings(this.house, targetId, { in_use: cleaned }));
  }

  private onInUseShuttersSelect(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    const targetId = select.dataset["target"];
    if (!targetId) return;
    const prev = this.house.areas[targetId]?.in_use ?? {};
    const shutters = select.value === "" ? undefined : Number(select.value);
    const next = { ...prev, ...(shutters !== undefined ? { shutters } : {}) };
    if (shutters === undefined) delete (next as { shutters?: number }).shutters;
    const cleaned = next.heating === undefined && next.shutters === undefined ? undefined : next;
    this.emitHouse(updateAreaSettings(this.house, targetId, { in_use: cleaned }));
  }

  private onInUseShutters(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const targetId = input.dataset["target"];
    if (!targetId) return;
    const prev = this.house.areas[targetId]?.in_use ?? {};
    const shutters = Number(input.value);
    this.emitHouse(updateAreaSettings(this.house, targetId, { in_use: { ...prev, shutters } }));
  }

  private onClearAfterInput(event: Event): void {
    if (this.selected.kind !== "area") return;
    this.beginTextEdit();
    const raw = (event.currentTarget as HTMLInputElement).value;
    if (raw === "") return;
    const prev = this.house.areas[this.selected.id]?.presence ?? {};
    const clear_after = Math.max(0, Math.round(Number(raw) || 0));
    this.emitHouseUpdate(
      updateAreaSettings(this.house, this.selected.id, {
        presence: { ...prev, clear_after },
      }),
    );
  }

  private addAreaLight(event: Event): void {
    if (this.selected.kind !== "area") return;
    const select = event.currentTarget as HTMLSelectElement;
    const entity = select.value;
    if (!entity) return;
    select.value = "";
    const existing = this.house.areas[this.selected.id]?.lights ?? [];
    this.emitHouse(
      updateAreaSettings(this.house, this.selected.id, {
        lights: [...existing, { entity }],
      }),
    );
  }

  private onRoomAreaChange(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    const roomId = select.dataset["room"];
    if (!roomId || !select.value) return;
    this.emitHouse(updateRoomInPlan(this.house, this.planId, roomId, { area: select.value }));
    this.dispatchEvent(
      new CustomEvent<FloorplanSelection>("select-item", {
        detail: { kind: "area", id: select.value, roomId },
      }),
    );
  }

  private onRoomOutdoorsToggle(event: Event): void {
    const roomId = (event.currentTarget as HTMLElement).dataset["room"];
    const room = this.plan?.rooms.find((r) => r.id === roomId);
    if (!roomId || !room) return;
    this.emitHouse(
      updateRoomInPlan(this.house, this.planId, roomId, { is_outdoors: !room.is_outdoors }),
    );
  }

  private onRemoveRoom(event: Event): void {
    const roomId = (event.currentTarget as HTMLElement).dataset["room"];
    if (!roomId) return;
    this.emitHouse(removeRoomFromPlan(this.house, this.planId, roomId));
    this.goBack();
  }

  private onGroupNameFocus(): void {
    if (this.selected.kind === "group") {
      const groupId = this.selected.id;
      this.groupNameBeforeEdit = this.house.groups.find((g) => g.id === groupId)?.name;
    }
    this.beginTextEdit();
  }

  private onGroupNameInput(event: Event): void {
    if (this.selected.kind !== "group") return;
    const groupId = this.selected.id;
    this.beginTextEdit();
    const name = (event.currentTarget as HTMLInputElement).value;
    const group = this.house.groups.find((g) => g.id === groupId);
    if (!group || group.name === name) return;
    this.emitHouseUpdate(updateAreaGroup(this.house, groupId, { name }));
  }

  private onGroupNameBlur(event: Event): void {
    if (this.selected.kind === "group") {
      const groupId = this.selected.id;
      const input = event.currentTarget as HTMLInputElement;
      const trimmed = input.value.trim();
      const group = this.house.groups.find((g) => g.id === groupId);
      if (group) {
        if (!trimmed) {
          const fallback = this.groupNameBeforeEdit || this.texts.new_group_name;
          input.value = fallback;
          if (group.name !== fallback) {
            this.emitHouseUpdate(updateAreaGroup(this.house, group.id, { name: fallback }));
          }
        } else if (group.name !== trimmed) {
          input.value = trimmed;
          this.emitHouseUpdate(updateAreaGroup(this.house, group.id, { name: trimmed }));
        }
      }
    }
    this.endTextEdit();
  }

  private addGroupMember(event: Event): void {
    const sel = this.selected;
    if (sel.kind !== "group") return;
    const select = event.currentTarget as HTMLSelectElement;
    const areaId = select.value;
    if (!areaId) return;
    select.value = "";
    const group = this.house.groups.find((g) => g.id === sel.id);
    if (!group || group.areas.includes(areaId)) return;
    this.emitHouse(updateAreaGroup(this.house, group.id, { areas: [...group.areas, areaId] }));
  }

  private removeGroupMember(event: Event): void {
    const sel = this.selected;
    if (sel.kind !== "group") return;
    const areaId = (event.currentTarget as HTMLElement).dataset["area"];
    const group = this.house.groups.find((g) => g.id === sel.id);
    if (!areaId || !group) return;
    this.emitHouse(
      updateAreaGroup(this.house, group.id, {
        areas: group.areas.filter((id) => id !== areaId),
      }),
    );
  }

  private deleteGroup(): void {
    if (this.selected.kind !== "group") return;
    this.emitHouse(removeAreaGroup(this.house, this.selected.id));
    this.goBack();
  }

  private currentOpening(): Opening | undefined {
    const sel = this.selected;
    return sel.kind === "opening" ? this.house.openings.find((o) => o.id === sel.id) : undefined;
  }

  private onOpeningNameInput(event: Event): void {
    const opening = this.currentOpening();
    if (!opening) return;
    this.beginTextEdit();
    const raw = (event.currentTarget as HTMLInputElement).value;
    const name = raw ? raw : undefined;
    if (opening.name === name) return;
    this.emitHouseUpdate(updateOpening(this.house, opening.id, { name }));
  }

  private onOpeningNameBlur(event: Event): void {
    const opening = this.currentOpening();
    if (opening) {
      const input = event.currentTarget as HTMLInputElement;
      const trimmed = input.value.trim() || undefined;
      if (input.value !== (trimmed ?? "")) input.value = trimmed ?? "";
      if (opening.name !== trimmed) {
        this.emitHouseUpdate(updateOpening(this.house, opening.id, { name: trimmed }));
      }
    }
    this.endTextEdit();
  }

  private onOpeningKind(event: Event): void {
    const opening = this.currentOpening();
    if (!opening) return;
    const kind = (event.currentTarget as HTMLSelectElement).value as OpeningKind;
    const patch: Partial<Opening> =
      kind === "passage"
        ? { kind, contact: undefined, shutter: undefined, is_alarmed: undefined }
        : { kind };
    this.emitHouse(updateOpening(this.house, opening.id, patch));
  }

  private onOpeningEntity(event: Event): void {
    const opening = this.currentOpening();
    if (!opening) return;
    const select = event.currentTarget as HTMLSelectElement;
    const field = select.dataset["field"] as "contact" | "shutter" | undefined;
    if (!field) return;
    this.emitHouse(updateOpening(this.house, opening.id, { [field]: select.value || undefined }));
  }

  private onOpeningAlarmToggle(): void {
    const opening = this.currentOpening();
    if (!opening) return;
    this.emitHouse(updateOpening(this.house, opening.id, { is_alarmed: !opening.is_alarmed }));
  }

  private onOpeningWidth(event: Event): void {
    const opening = this.currentOpening();
    if (!opening?.place) return;
    const width = Math.min(
      this.openingMaxWidth(opening),
      Number((event.currentTarget as HTMLInputElement).value),
    );
    this.emitHouse(updateOpening(this.house, opening.id, { place: { ...opening.place, width } }));
  }

  private onOpeningDouble(event: Event): void {
    const opening = this.currentOpening();
    if (!opening) return;
    const is_double = (event.currentTarget as HTMLElement).dataset["double"] === "1";
    this.emitHouse(updateOpening(this.house, opening.id, { is_double }));
  }

  private onOpeningOutwards(event: Event): void {
    const opening = this.currentOpening();
    if (!opening) return;
    const opens_outwards = (event.currentTarget as HTMLElement).dataset["out"] === "1";
    this.emitHouse(updateOpening(this.house, opening.id, { opens_outwards }));
  }

  private onOpeningHinge(event: Event): void {
    const opening = this.currentOpening();
    if (!opening) return;
    const hinge = (event.currentTarget as HTMLElement).dataset["hinge"] as Hinge | undefined;
    if (hinge) this.emitHouse(updateOpening(this.house, opening.id, { hinge }));
  }

  private onShutterLiveSlide(event: Event): void {
    const opening = this.currentOpening();
    if (!opening?.shutter) return;
    const closedPct = Number((event.currentTarget as HTMLInputElement).value);
    this.dispatchEvent(
      new CustomEvent("cover-position", {
        detail: {
          entityId: opening.shutter,
          position: Math.max(0, Math.min(100, 100 - closedPct)),
        },
      }),
    );
  }

  private onUnplaceOpening(): void {
    const opening = this.currentOpening();
    if (!opening) return;
    this.confirmingDeleteOpening = false;
    this.emitHouse(unplaceOpening(this.house, opening.id));
    this.goBack();
  }

  private askDeleteOpening(): void {
    this.confirmingDeleteOpening = true;
  }

  private cancelDeleteOpening(): void {
    this.confirmingDeleteOpening = false;
  }

  private confirmDeleteOpening(): void {
    const opening = this.currentOpening();
    if (!opening) return;
    this.confirmingDeleteOpening = false;
    this.emitHouse(removeOpening(this.house, opening.id));
    this.goBack();
  }

  private onLightAreaChange(event: Event): void {
    if (this.selected.kind !== "light") return;
    const areaId = (event.currentTarget as HTMLSelectElement).value;
    if (areaId) {
      this.emitHouse(moveLightArea(this.house, this.selected.entity, areaId));
    }
    this.dispatchEvent(
      new CustomEvent("entity-area-change", {
        detail: { entityId: this.selected.entity, areaId: areaId || null },
      }),
    );
  }

  private onLightShape(event: Event): void {
    if (this.selected.kind !== "light") return;
    const shape = (event.currentTarget as HTMLElement).dataset["shape"] as GlowShape | undefined;
    if (!shape) return;
    this.emitHouse(updatePlanItem(this.house, this.planId, this.selected.entity, { shape }));
  }

  private onLightSlider(event: Event): void {
    if (this.selected.kind !== "light") return;
    const input = event.currentTarget as HTMLInputElement;
    const prop = input.dataset["prop"] as
      | keyof Pick<PlanItem, "reach" | "angle" | "direction">
      | undefined;
    if (!prop) return;
    this.emitHouse(
      updatePlanItem(this.house, this.planId, this.selected.entity, {
        [prop]: Number(input.value),
      }),
    );
  }

  private onRemoveLight(): void {
    if (this.selected.kind !== "light") return;
    this.emitHouse(removeLightFromPlan(this.house, this.planId, this.selected.entity));
    this.goBack();
  }
}

function formatOpeningSummary(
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

function openingIcon(kind: OpeningKind): string {
  if (kind === "door") return mdiDoorClosed;
  if (kind === "garage") return mdiGarage;
  return mdiWindowClosedVariant;
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-detail": AreasDetailPanel;
  }
}
