import {
  mdiCalendarCheckOutline,
  mdiChevronLeft,
  mdiClose,
  mdiHome,
  mdiHomeAssistant,
  mdiLightbulbOutline,
  mdiMapMarkerPlusOutline,
  mdiMotionSensor,
  mdiPlus,
  mdiRadiator,
  mdiTrashCanOutline,
  mdiWindowClosedVariant,
} from "@mdi/js";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type FloorplanSelection,
  isOpeningOpen,
  itemIcon,
  lightLiveState,
  resolveIcon,
  shutterClosedPercent,
} from "#features/floorplan";
import {
  type AreaRegistryUpdate,
  type AreasHass,
  type AreasTexts,
  areasStyles,
  type EntityOption,
  type EntitySelect,
  entityFriendlyName,
  listDomainEntities,
  listPresenceEntities,
  openingDisplayName,
} from "#shared/areas-kit";
import type {
  AreaInfo,
  EntityStates,
  GlowShape,
  Hinge,
  House,
  Opening,
  OpeningKind,
  Plan,
  PlanItem,
  RoomSummary,
  ScheduleKind,
  Screen,
} from "#shared/domain";
import {
  isOutdoorsPlan,
  lightsIn,
  moveLightArea,
  removeAreaGroup,
  removeItemFromPlan,
  removeOpening,
  roomAt,
  unplaceOpening,
  updateAreaGroup,
  updateAreaSettings,
  updateOpening,
  updatePlanItem,
} from "#shared/house";
import { buttonReset } from "#shared/ui";
import { renderDisplayDetail } from "./detail-panel-display";
import {
  type DetailItemCallbacks,
  formatOpeningSummary,
  isOpeningPlaced,
  openingIcon,
  openingMaxWidth,
  renderItemDetail,
  renderOpeningDetail,
} from "./detail-panel-items";
import { renderDeviceCard } from "./device-card";
import "#shared/areas-kit";

/**
 * Displays and edits details of the currently selected area, group, opening, or device in Live mode.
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
  /** What displays on the walls can show. */
  @property({ attribute: false }) panels: readonly RoomSummary[] = [];
  @property({ attribute: false }) screens: readonly Screen[] = [];
  @property({ attribute: false }) planId = "";
  @property({ attribute: false }) selected!: FloorplanSelection;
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

  private get itemCallbacks(): DetailItemCallbacks {
    return {
      renderBack: () => this.renderBack(),
      onTextFocus: () => this.onTextFocus(),
      onTextBlur: () => this.onTextBlur(),
      onOpeningNameInput: (e) => this.onOpeningNameInput(e),
      onOpeningNameBlur: (e) => this.onOpeningNameBlur(e),
      onOpeningKind: (e) => this.onOpeningKind(e),
      onOpeningEntity: (e) => this.onOpeningEntity(e),
      onOpeningToggle: (event) => this.onOpeningToggle(event),
      onOpeningWidth: (e) => this.onOpeningWidth(e),
      onOpeningDouble: (e) => this.onOpeningDouble(e),
      onOpeningOutwards: (e) => this.onOpeningOutwards(e),
      onOpeningHinge: (e) => this.onOpeningHinge(e),
      onShutterLiveSlide: (e) => this.onShutterLiveSlide(e),
      onUnplaceOpening: () => this.onUnplaceOpening(),
      askDeleteOpening: () => {
        this.confirmingDeleteOpening = true;
      },
      cancelDeleteOpening: () => {
        this.confirmingDeleteOpening = false;
      },
      confirmDeleteOpening: () => this.confirmDeleteOpening(),
      onItemAreaChange: (e) => this.onItemAreaChange(e),
      onItemShape: (e) => this.onItemShape(e),
      onItemNumber: (e) => this.onItemNumber(e),
      onRemoveItem: () => this.onRemoveItem(),
      onButton: (e) => this.pressButton(e),
    };
  }

  protected override render(): TemplateResult | typeof nothing {
    const { selected } = this;
    if (selected.kind === "area") return this.renderArea(selected.id);
    if (selected.kind === "group") return this.renderGroup(selected.id);
    if (selected.kind === "opening") {
      const opening = this.house.openings.find((o) => o.id === selected.id);
      if (!opening) return nothing;
      return renderOpeningDetail(
        this.house,
        this.areas,
        this.states,
        opening,
        this.confirmingDeleteOpening,
        this.source,
        this.texts,
        this.itemCallbacks,
      );
    }
    const found = this.selectedPlanItem();
    if (!found) return nothing;
    if (found.item.kind === "panel") {
      return renderDisplayDetail(
        found.plan,
        this.areas,
        found.item,
        this.panels,
        this.screens,
        this.texts,
        this.itemCallbacks,
      );
    }
    return renderItemDetail(
      this.house,
      found.plan,
      this.areas,
      found.item,
      this.source,
      this.texts,
      this.itemCallbacks,
    );
  }

  private selectedPlanItem(): { readonly plan: Plan; readonly item: PlanItem } | undefined {
    const sel = this.selected;
    if (sel.kind === "light") {
      for (const plan of this.house.plans) {
        const item = plan.items.find((i) => i.entity === sel.entity);
        if (item) return { plan, item };
      }
      return undefined;
    }
    if (sel.kind === "item") {
      for (const plan of this.house.plans) {
        const item = plan.items.find((i) => i.id === sel.id);
        if (item) return { plan, item };
      }
    }
    return undefined;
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
    return html`
      <div class="row">
        <div class="grow">${label}</div>
        <rp-entity-select
          data-field=${fieldKey}
          .label=${label}
          .value=${value ?? ""}
          .options=${options}
          .areas=${this.areas}
          .areaId=${this.selected.kind === "area" ? this.selected.id : null}
          .source=${this.source}
          .texts=${this.texts}
          @change=${onChange}
        ></rp-entity-select>
      </div>
    `;
  }

  private renderArea(areaId: string): TemplateResult {
    const { house } = this;
    const area = this.areas.find((a) => a.id === areaId);
    const settings = house.areas[areaId] ?? {};
    const plugins = house.plugins;
    const plan = this.plan;

    return html`
      <div class="col">
        ${this.renderBack()}
        ${this.renderAreaSensorsCard(areaId, area, settings, plan)}
        ${plugins.includes("heating") ? this.renderAreaHeatingCard(settings) : nothing}
        ${renderDeviceCard(this.source, this.states, areaId, false, this.texts)}
      </div>

      <div class="col">
        ${plugins.includes("lights") ? this.renderAreaLightsCard(areaId) : nothing}
        ${plugins.includes("openings") ? this.renderAreaOpeningsCard(areaId) : nothing}
        ${plugins.includes("presence") ? this.renderAreaPresenceCard(settings) : nothing}
      </div>
    `;
  }

  private renderAreaSensorsCard(
    areaId: string,
    area: AreaInfo | undefined,
    settings: NonNullable<House["areas"][string]>,
    plan: Plan | undefined,
  ): TemplateResult {
    const { house, texts, source } = this;
    const tempOptions = listDomainEntities(source, ["sensor"], ["temperature"]);
    const humOptions = listDomainEntities(source, ["sensor"], ["humidity"]);
    const occOptions = this.hasOccupancy
      ? listDomainEntities(source, ["binary_sensor"], ["occupancy", "motion", "presence"])
      : [];
    const subtitle = plan && isOutdoorsPlan(plan) ? texts.view_outdoors : (plan?.name ?? "");

    return html`
      <div class="card">
        <h2>
          <rp-icon .path=${resolveIcon(area?.icon, mdiHome)}></rp-icon>
          ${area?.name ?? areaId}
          <small>${subtitle}</small>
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
        <button class="lnk" data-area=${areaId} @click=${this.openRoom}>
          <rp-icon .path=${mdiHome}></rp-icon>${texts.open_room}
        </button>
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

  private renderAreaLightsCard(areaId: string): TemplateResult {
    const { house, texts, states, source } = this;
    const areaLights = lightsIn(house, areaId);
    const placedEntities = new Set(
      house.plans.flatMap((p) =>
        p.items.map((i) => i.entity).filter((e): e is string => Boolean(e)),
      ),
    );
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
                    <rp-icon class="row-icon" .path=${itemIcon({ kind: "light", entity: light.entity }, house, states)}></rp-icon>
                    <div class="grow">
                      <strong>${name}</strong>
                      <small>${live.isOn ? texts.light_on : texts.light_off}</small>
                    </div>
                    ${
                      isPlaced
                        ? html`
                            <button class="lnk" data-light=${light.entity} data-area=${areaId} @click=${this.showLight}>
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
                <rp-entity-select
                  add
                  .label=${texts.add_light_or_switch}
                  .options=${unaddedLights}
                  .areas=${this.areas}
                  .areaId=${areaId}
                  .source=${this.source}
                  .texts=${texts}
                  @change=${this.addAreaLight}
                ></rp-entity-select>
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
    const placed = isOpeningPlaced(this.house, opening);
    return html`
      <div class="row" style=${open ? "--row-color:var(--ba-warn)" : ""}>
        <rp-icon class="row-icon" .path=${openingIcon(opening.kind)}></rp-icon>
        <div class="grow">
          <strong>${openingDisplayName(opening, this.areas, texts)}</strong>
          ${summary ? html`<small>${summary}</small>` : nothing}
        </div>
        ${
          !placed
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
              <rp-entity-select
                add
                data-presence-add="1"
                .label=${texts.presence_add_sensor}
                .options=${available}
                .areas=${this.areas}
                .areaId=${this.selected.kind === "area" ? this.selected.id : null}
                .source=${this.source}
                .texts=${texts}
                @change=${this.addPresenceSensor}
              ></rp-entity-select>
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

      ${deviceCard !== nothing ? html`<div class="col">${deviceCard}</div>` : nothing}
    `;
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
    if (id) {
      this.dispatchEvent(
        new CustomEvent<FloorplanSelection>("select-item", { detail: { kind: "area", id } }),
      );
    }
  }

  private showLight(event: Event): void {
    const { light: entity, area } = (event.currentTarget as HTMLElement).dataset;
    if (!entity) return;
    // Lamps in other rooms may be on the same switch.
    const lamp = this.house.plans
      .flatMap((plan) => plan.items.map((item) => ({ item, plan })))
      .filter(({ item }) => item.kind === "light" && item.entity === entity)
      .find(({ item, plan }) => roomAt(plan, [item.x, item.y])?.area === area);
    const detail: FloorplanSelection = lamp
      ? { kind: "item", id: lamp.item.id }
      : { kind: "light", entity };
    this.dispatchEvent(new CustomEvent<FloorplanSelection>("select-item", { detail }));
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
    if (openingId) this.dispatchEvent(new CustomEvent("place-opening", { detail: { openingId } }));
  }

  private placeLight(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const entity = el.dataset["light"];
    const areaId = el.dataset["area"];
    if (entity && areaId) {
      this.dispatchEvent(new CustomEvent("place-light", { detail: { entity, areaId } }));
    }
  }

  private pressButton(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["button"];
    this.dispatchEvent(new CustomEvent("button-press", { detail }));
  }

  private openRoom(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["area"];
    this.dispatchEvent(new CustomEvent("room-open", { detail }));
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
    const select = event.currentTarget as EntitySelect;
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
    if (kind) this.dispatchEvent(new CustomEvent<ScheduleKind>("open-schedule", { detail: kind }));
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
    const select = event.currentTarget as EntitySelect;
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

  private onGroupNameFocus(): void {
    const sel = this.selected;
    if (sel.kind === "group") {
      this.groupNameBeforeEdit = this.house.groups.find((g) => g.id === sel.id)?.name;
    }
    this.beginTextEdit();
  }

  private onGroupNameInput(event: Event): void {
    const sel = this.selected;
    if (sel.kind !== "group") return;
    this.beginTextEdit();
    const name = (event.currentTarget as HTMLInputElement).value;
    const group = this.house.groups.find((g) => g.id === sel.id);
    if (!group || group.name === name) return;
    this.emitHouseUpdate(updateAreaGroup(this.house, group.id, { name }));
  }

  private onGroupNameBlur(event: Event): void {
    const sel = this.selected;
    if (sel.kind === "group") {
      const input = event.currentTarget as HTMLInputElement;
      const trimmed = input.value.trim();
      const group = this.house.groups.find((g) => g.id === sel.id);
      if (group) {
        const nextName = trimmed || this.groupNameBeforeEdit || this.texts.new_group_name;
        input.value = nextName;
        if (group.name !== nextName) {
          this.emitHouseUpdate(updateAreaGroup(this.house, group.id, { name: nextName }));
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
      updateAreaGroup(this.house, group.id, { areas: group.areas.filter((id) => id !== areaId) }),
    );
  }

  private deleteGroup(): void {
    const sel = this.selected;
    if (sel.kind !== "group") return;
    this.emitHouse(removeAreaGroup(this.house, sel.id));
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
    const field = select.dataset["field"] as "contact" | "second_contact" | "shutter" | undefined;
    if (field) {
      this.emitHouse(updateOpening(this.house, opening.id, { [field]: select.value || undefined }));
    }
  }

  private onOpeningToggle(event: Event): void {
    const field =
      (event.currentTarget as HTMLElement).dataset["toggle"] === "stays_shut"
        ? "stays_shut"
        : "is_alarmed";
    const opening = this.currentOpening();
    if (opening) {
      this.emitHouse(updateOpening(this.house, opening.id, { [field]: !opening[field] }));
    }
  }

  private onOpeningWidth(event: Event): void {
    const opening = this.currentOpening();
    const input = event.currentTarget as HTMLInputElement;
    if (!opening?.place || !input.reportValidity()) return;
    const width = Math.min(openingMaxWidth(this.house, opening), Number(input.value));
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

  private confirmDeleteOpening(): void {
    const opening = this.currentOpening();
    if (!opening) return;
    this.confirmingDeleteOpening = false;
    this.emitHouse(removeOpening(this.house, opening.id));
    this.goBack();
  }

  private onItemAreaChange(event: Event): void {
    const found = this.selectedPlanItem();
    if (!found?.item.entity) return;
    const areaId = (event.currentTarget as HTMLSelectElement).value;
    if (areaId) this.emitHouse(moveLightArea(this.house, found.item.entity, areaId, found.item.id));
    this.dispatchEvent(
      new CustomEvent("entity-area-change", {
        detail: { entityId: found.item.entity, areaId: areaId || null },
      }),
    );
  }

  private onItemShape(event: Event): void {
    const found = this.selectedPlanItem();
    const shape = (event.currentTarget as HTMLElement).dataset["shape"] as GlowShape | undefined;
    if (!found || !shape) return;
    this.emitHouse(updatePlanItem(this.house, found.plan.id, found.item.id, { shape }));
  }

  private onItemNumber(event: Event): void {
    const found = this.selectedPlanItem();
    const input = event.currentTarget as HTMLInputElement;
    const prop = input.dataset["prop"] as
      | keyof Pick<PlanItem, "reach" | "angle" | "direction">
      | undefined;
    if (!found || !prop || !input.reportValidity()) return;
    this.emitHouse(
      updatePlanItem(this.house, found.plan.id, found.item.id, { [prop]: Number(input.value) }),
    );
  }

  private onRemoveItem(): void {
    const found = this.selectedPlanItem();
    if (!found) return;
    this.emitHouse(removeItemFromPlan(this.house, found.plan.id, found.item.id));
    this.goBack();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-detail": AreasDetailPanel;
  }
}
