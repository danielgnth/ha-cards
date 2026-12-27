import {
  mdiAlertCircleOutline,
  mdiChevronRight,
  mdiDoorClosed,
  mdiGarage,
  mdiHome,
  mdiLightSwitch,
  mdiMapMarkerPlusOutline,
  mdiPlus,
  mdiRadiator,
  mdiWindowClosedVariant,
  mdiWindowShutter,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  type FloorplanSelection,
  isOpeningOpen,
  lightLiveState,
  resolveIcon,
  roomLiveState,
} from "#features/floorplan";
import {
  type AreasHass,
  type AreasTexts,
  areasStyles,
  entityFriendlyName,
  formatText,
  haTemperatureUnit,
  openingDisplayName,
} from "#shared/areas-kit";
import type { AreaGroup, AreaInfo, EntityStates, House, HouseHint, Opening } from "#shared/domain";
import { hasAreaSettings, isIndoorRoom, type PlanViewTarget, roomAt } from "#shared/house";
import { buttonReset } from "#shared/ui";

/**
 * Displays the list of areas and groups for the current live view alongside the "To sort out" hints card.
 */
@customElement("rp-areas-overview")
export class AreasOverviewPanel extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: contents;
      }
      .list {
        margin-top: 8px;
      }
      .hint-select {
        width: auto;
        max-width: 130px;
        height: 32px;
        font-size: 12px;
      }
      .unplaced-main {
        display: flex;
        align-items: center;
        gap: 12px;
        flex: 1;
        min-width: 0;
        min-height: 44px;
      }
      .unplaced-main > .grow {
        flex: 1;
        min-width: 0;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) hints: readonly HouseHint[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  @property({ attribute: false }) view!: PlanViewTarget;
  @property({ attribute: false }) viewName = "";
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) source?: AreasHass;

  protected override render(): TemplateResult {
    return html`
      <div class="col">
        ${hasAreaSettings(this.house) || this.areas.length === 0 ? nothing : this.renderFillCard()}
        ${this.renderAreasCard()}
      </div>
      <div class="col">${this.hints.length > 0 ? this.renderHintsCard() : nothing}</div>
    `;
  }

  /** Whoever starts with a map or an empty floor has not told what is in the areas. */
  private renderFillCard(): TemplateResult {
    const { texts } = this;
    return html`
      <div class="card">
        <h3>${texts.fill_title}</h3>
        <p class="note">${texts.fill_text}</p>
        <button class="btn-primary" @click=${this.fillAreas}>${texts.fill_button}</button>
      </div>
    `;
  }

  private fillAreas(): void {
    this.dispatchEvent(new CustomEvent("areas-fill"));
  }

  private visibleAreas(): AreaInfo[] {
    const plan = this.house.plans.find(({ id }) => id === this.view.planId);
    if (!plan) return [];
    const wantOutdoors = this.view.kind === "outdoors";
    const byId = new Map(this.areas.map((a) => [a.id, a]));
    const ordered: AreaInfo[] = [];
    const seen = new Set<string>();
    for (const room of plan.rooms) {
      if (!wantOutdoors && !isIndoorRoom(room)) continue;
      if (!room.area) continue;
      const area = byId.get(room.area);
      if (!area || seen.has(area.id)) continue;
      seen.add(area.id);
      ordered.push(area);
    }
    return ordered;
  }

  private unplacedItems(): {
    readonly areas: readonly AreaInfo[];
    readonly openings: readonly Opening[];
  } {
    const placedAreaIds = new Set<string>();
    const placedWallKeys = new Set<string>();
    for (const plan of this.house.plans) {
      for (const room of plan.rooms) {
        if (room.area) placedAreaIds.add(room.area);
      }
      for (const wall of plan.walls ?? []) {
        placedWallKeys.add(`${plan.id}:${wall.id}`);
      }
    }
    return {
      areas: this.areas.filter((a) => !placedAreaIds.has(a.id)),
      openings: this.house.openings.filter(
        (o) => !o.place || !placedWallKeys.has(`${o.place.plan}:${o.place.wall}`),
      ),
    };
  }

  private renderAreasCard(): TemplateResult {
    const { texts } = this;
    const areas = this.visibleAreas();
    const visibleIds = new Set(areas.map((a) => a.id));
    const areasById = new Map(this.areas.map((a) => [a.id, a]));
    const matchingGroups = this.house.groups.filter((g) =>
      g.areas.some((id) => visibleIds.has(id)),
    );
    const groupedIds = new Set(matchingGroups.flatMap((g) => g.areas));
    const standalone = areas.filter((a) => !groupedIds.has(a.id));
    const unplaced = this.unplacedItems();
    const countLabel =
      areas.length === 1
        ? texts.areas_count_one
        : formatText(texts.areas_count_many, { n: areas.length });

    return html`
      <div class="card">
        <h2>
          <rp-icon .path=${mdiHome}></rp-icon>
          ${this.viewName}
          <small>${countLabel}</small>
        </h2>
        <div class="list">
          ${standalone.map((area) => this.renderAreaRow(area, areasById, false))}
          ${matchingGroups.map(
            (group) => html`
            ${this.renderGroupRow(group, areasById)}
            ${group.areas
              .map((id) => areasById.get(id))
              .filter((area): area is AreaInfo => area !== undefined)
              .map((area) => this.renderAreaRow(area, areasById, true))}
          `,
          )}
        </div>
        <button class="lnk" @click=${this.combineAreas}>
          <rp-icon .path=${mdiPlus}></rp-icon>${texts.combine_areas}
        </button>
        ${
          unplaced.areas.length > 0 || unplaced.openings.length > 0
            ? html`
                <div class="subhead">${texts.not_on_plan}</div>
                ${unplaced.areas.map((area) => this.renderUnplacedAreaRow(area))}
                ${unplaced.openings.map((opening) => this.renderUnplacedOpeningRow(opening))}
              `
            : nothing
        }
      </div>
    `;
  }

  private renderUnplacedAreaRow(area: AreaInfo): TemplateResult {
    const { texts } = this;
    return html`
      <div class="row">
        <button class="unplaced-main row-btn" data-area=${area.id} @click=${this.pickArea}>
          <rp-icon class="row-icon" .path=${resolveIcon(area.icon, mdiHome)}></rp-icon>
          <div class="grow"><strong>${area.name}</strong></div>
        </button>
        <button class="lnk" data-area=${area.id} @click=${this.placeArea}>
          <rp-icon .path=${mdiMapMarkerPlusOutline}></rp-icon>${texts.place}
        </button>
      </div>
    `;
  }

  private renderUnplacedOpeningRow(opening: Opening): TemplateResult {
    const { texts } = this;
    const icon =
      opening.kind === "door"
        ? mdiDoorClosed
        : opening.kind === "garage"
          ? mdiGarage
          : mdiWindowClosedVariant;
    const canPlace = this.house.plans.some((p) => (p.walls ?? []).length > 0);
    return html`
      <div class="row">
        <button class="unplaced-main row-btn" data-opening=${opening.id} @click=${this.pickOpening}>
          <rp-icon class="row-icon" .path=${icon}></rp-icon>
          <div class="grow">
            <strong>${openingDisplayName(opening, this.areas, texts)}</strong>
          </div>
        </button>
        ${
          canPlace
            ? html`
                <button class="lnk" data-opening=${opening.id} @click=${this.placeOpening}>
                  <rp-icon .path=${mdiMapMarkerPlusOutline}></rp-icon>${texts.place}
                </button>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderAreaRow(
    area: AreaInfo,
    areasById: ReadonlyMap<string, AreaInfo>,
    isChild: boolean,
  ): TemplateResult {
    const summary = this.areaSummary(area.id, areasById);
    return html`
      <button
        class="row row-btn ${isChild ? "kid" : ""}"
        data-area=${area.id}
        @click=${this.pickArea}
      >
        <rp-icon class="row-icon" .path=${resolveIcon(area.icon, mdiHome)}></rp-icon>
        <div class="grow"><strong>${area.name}</strong></div>
        ${summary ? html`<small>${summary}</small>` : nothing}
        <rp-icon class="row-chevron" .path=${mdiChevronRight}></rp-icon>
      </button>
    `;
  }

  private renderGroupRow(
    group: AreaGroup,
    areasById: ReadonlyMap<string, AreaInfo>,
  ): TemplateResult {
    const summary = this.groupSummary(group, areasById);
    return html`
      <button class="row row-btn" data-group=${group.id} @click=${this.pickGroup}>
        <rp-icon class="row-icon" .path=${resolveIcon(group.icon, mdiHome)}></rp-icon>
        <div class="grow"><strong>${group.name}</strong></div>
        ${summary ? html`<small>${summary}</small>` : nothing}
        <rp-icon class="row-chevron" .path=${mdiChevronRight}></rp-icon>
      </button>
    `;
  }

  private areaSummary(areaId: string, areasById: ReadonlyMap<string, AreaInfo>): string {
    const { house, states, texts } = this;
    const parts: string[] = [];
    if (house.plugins.includes("lights")) {
      const lightsOn = this.areaLightIds(areaId).filter(
        (entity) => lightLiveState(entity, states).isOn,
      ).length;
      if (lightsOn === 1) parts.push(texts.light_count_one);
      else if (lightsOn > 1) parts.push(formatText(texts.light_count_many, { n: lightsOn }));
    }
    if (house.plugins.includes("openings")) {
      const openCount = house.openings.filter(
        (o) => o.area === areaId && isOpeningOpen(o, states),
      ).length;
      if (openCount === 1) parts.push(texts.open_window);
      else if (openCount > 1) parts.push(formatText(texts.open_windows_many, { n: openCount }));
    }
    const live = roomLiveState(areaId, areasById, house, states);
    if (live.temperature) {
      parts.push(`${live.temperature} ${live.temperatureUnit ?? haTemperatureUnit(this.source)}`);
    }
    return parts.join(" · ");
  }

  private groupSummary(group: AreaGroup, areasById: ReadonlyMap<string, AreaInfo>): string {
    const { house, states, texts } = this;
    const parts: string[] = [];
    const temps: number[] = [];
    const units = new Set<string>();
    let openCount = 0;
    for (const id of group.areas) {
      const live = roomLiveState(id, areasById, house, states);
      if (live.temperature) {
        temps.push(Number(live.temperature));
        if (live.temperatureUnit) units.add(live.temperatureUnit);
      }
      openCount += house.openings.filter((o) => o.area === id && isOpeningOpen(o, states)).length;
    }
    if (openCount === 1) parts.push(texts.open_window);
    else if (openCount > 1) parts.push(formatText(texts.open_windows_many, { n: openCount }));
    if (temps.length > 0) {
      const avg = temps.reduce((a, b) => a + b, 0) / temps.length;
      const unit =
        units.size === 1
          ? ([...units][0] ?? haTemperatureUnit(this.source))
          : haTemperatureUnit(this.source);
      parts.push(`${avg.toFixed(1)} ${unit}`);
    }
    return parts.join(" · ");
  }

  private areaLightIds(areaId: string): string[] {
    const ids = new Set((this.house.areas[areaId]?.lights ?? []).map((l) => l.entity));
    for (const plan of this.house.plans) {
      for (const item of plan.items) {
        if (item.kind !== "light" || !item.entity) continue;
        if (roomAt(plan, [item.x, item.y])?.area === areaId) {
          ids.add(item.entity);
        }
      }
    }
    return [...ids];
  }

  private renderHintsCard(): TemplateResult {
    const { hints, texts } = this;
    const areasById = new Map(this.areas.map((a) => [a.id, a]));
    return html`
      <div class="card">
        <h3 class="warn">
          <rp-icon .path=${mdiAlertCircleOutline}></rp-icon>
          ${texts.to_sort_out}
          <span>${hints.length}</span>
        </h3>
        ${hints.map((hint) => this.renderHintRow(hint, areasById))}
      </div>
    `;
  }

  private renderHintRow(hint: HouseHint, areasById: ReadonlyMap<string, AreaInfo>): TemplateResult {
    const { house, texts, source } = this;
    const opening = house.openings.find(({ id }) => id === hint.subject);
    const title = opening
      ? openingDisplayName(opening, this.areas, texts)
      : entityFriendlyName(source, hint.subject);
    const areaName = hint.area ? (areasById.get(hint.area)?.name ?? hint.area) : "";

    let subtitle: string;
    let icon = mdiAlertCircleOutline;
    if (hint.kind === "contact_missing") {
      subtitle = texts.hint_contact_missing;
      icon = mdiWindowClosedVariant;
    } else if (hint.kind === "light_not_placed") {
      subtitle = areaName
        ? formatText(texts.hint_light_not_placed, { area: areaName })
        : texts.hint_light_not_placed_plain;
      icon = mdiLightSwitch;
    } else if (hint.kind === "without_area") {
      subtitle = texts.hint_without_area;
      icon = hint.subject.startsWith("cover.") ? mdiWindowShutter : mdiLightSwitch;
    } else if (hint.kind === "preset_missing") {
      subtitle = texts.hint_preset_missing;
      icon = mdiRadiator;
    } else {
      subtitle = texts.hint_entity_missing;
    }

    return html`
      <div class="row" style="--row-color:var(--ba-warn)">
        <rp-icon class="row-icon" .path=${icon}></rp-icon>
        <div class="grow">
          <strong>${title}</strong>
          <small>${subtitle}</small>
        </div>
        ${
          hint.kind === "without_area"
            ? html`
                <select
                  class="field hint-select"
                  aria-label=${texts.choose}
                  data-entity=${hint.subject}
                  @change=${this.assignHintArea}
                >
                  <option value="">${texts.choose}</option>
                  ${this.areas.map((area) => html`<option value=${area.id}>${area.name}</option>`)}
                </select>
              `
            : html`
                <button
                  class="lnk"
                  data-kind=${hint.kind}
                  data-subject=${hint.subject}
                  data-area=${hint.area ?? ""}
                  @click=${this.showHint}
                >
                  ${texts.show}
                </button>
              `
        }
      </div>
    `;
  }

  private pickArea(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["area"];
    if (!id) return;
    this.dispatchEvent(
      new CustomEvent<FloorplanSelection>("select-item", { detail: { kind: "area", id } }),
    );
  }

  private pickOpening(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["opening"];
    if (!id) return;
    this.dispatchEvent(
      new CustomEvent<FloorplanSelection>("select-item", { detail: { kind: "opening", id } }),
    );
  }

  private placeArea(event: Event): void {
    const areaId = (event.currentTarget as HTMLElement).dataset["area"];
    if (!areaId) return;
    this.dispatchEvent(new CustomEvent("place-area", { detail: { areaId } }));
  }

  private placeOpening(event: Event): void {
    const openingId = (event.currentTarget as HTMLElement).dataset["opening"];
    if (!openingId) return;
    this.dispatchEvent(new CustomEvent("place-opening", { detail: { openingId } }));
  }

  private pickGroup(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["group"];
    if (!id) return;
    this.dispatchEvent(
      new CustomEvent<FloorplanSelection>("select-item", { detail: { kind: "group", id } }),
    );
  }

  private combineAreas(): void {
    this.dispatchEvent(new CustomEvent("create-group"));
  }

  private showHint(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const kind = el.dataset["kind"];
    const subject = el.dataset["subject"];
    const area = el.dataset["area"];
    if (!kind || !subject) return;
    if (kind === "contact_missing") {
      this.dispatchEvent(
        new CustomEvent<FloorplanSelection>("select-item", {
          detail: { kind: "opening", id: subject },
        }),
      );
    } else if (kind === "preset_missing" && !area) {
      this.dispatchEvent(new CustomEvent("open-schedule", { detail: "heating" }));
    } else if (area) {
      this.dispatchEvent(
        new CustomEvent<FloorplanSelection>("select-item", { detail: { kind: "area", id: area } }),
      );
    }
  }

  private assignHintArea(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    const entityId = select.dataset["entity"];
    const areaId = select.value;
    if (!entityId || !areaId) return;
    this.dispatchEvent(new CustomEvent("entity-area-change", { detail: { entityId, areaId } }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-overview": AreasOverviewPanel;
  }
}
