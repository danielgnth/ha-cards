import { mdiCheck, mdiMagnify } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { AreaInfo, House, ItemKind } from "#shared/domain";
import { buttonReset } from "#shared/ui";
import { type AreasHass, type EntityOption, entityHaAreaId, listItemEntities } from "./hass";
import { areasStyles } from "./styles";
import { type AreasTexts, formatText } from "./texts";

const MAX_RENDERED = 60;

interface GroupedEntities {
  readonly inAreaUnplaced: readonly EntityOption[];
  readonly otherUnplaced: readonly EntityOption[];
  readonly allRemaining: readonly EntityOption[];
}

/**
 * Fast, searchable grouped entity picker built to stay responsive with 300+ devices.
 * Groups entities into: (1) in this area, not placed yet, (2) not placed yet elsewhere, (3) all.
 */
@customElement("rp-entity-picker")
export class AreasEntityPicker extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
      }
      .search-wrap {
        position: relative;
        display: flex;
        align-items: center;
        margin-bottom: 8px;
      }
      .search-icon {
        position: absolute;
        left: 10px;
        color: var(--ba-sub);
        pointer-events: none;
        --rp-icon-size: 16px;
      }
      .search-input {
        width: 100%;
        height: 36px;
        padding: 0 10px 0 32px;
        border: 1px solid var(--ba-line);
        border-radius: 8px;
        background: var(--ba-bg);
        color: var(--ba-fg);
        font: inherit;
        font-size: 13px;
        box-sizing: border-box;
      }
      .search-input:focus {
        outline: none;
        border-color: var(--ba-pri);
      }
      .list {
        max-height: 280px;
        overflow-y: auto;
        border: 1px solid var(--ba-line);
        border-radius: 8px;
        background: var(--ba-bg);
      }
      .group-head {
        position: sticky;
        top: 0;
        z-index: 1;
        padding: 6px 10px;
        background: var(--ba-card);
        border-bottom: 1px solid var(--ba-line);
        color: var(--ba-sub);
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.02em;
      }
      .opt {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 7px 10px;
        box-sizing: border-box;
        border-bottom: 1px solid var(--ba-line);
        text-align: left;
      }
      .opt:last-child {
        border-bottom: 0;
      }
      .opt:hover {
        background: var(--ba-soft);
      }
      .opt[aria-selected="true"] {
        background: rgba(3, 155, 229, 0.14);
        color: var(--ba-pri);
      }
      .opt-text {
        flex: 1;
        min-width: 0;
      }
      .opt-name {
        display: block;
        font-size: 13px;
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .opt-id {
        display: block;
        color: var(--ba-sub);
        font-size: 11px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .opt-check {
        color: var(--ba-pri);
        flex: none;
        --rp-icon-size: 16px;
      }
      .empty-row {
        padding: 12px 10px;
        color: var(--ba-sub);
        font-size: 12px;
        text-align: center;
      }
    `,
  ];

  @property({ attribute: false }) house?: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  /** What is being placed, which decides what there is to choose from. */
  @property({ attribute: false }) kind: ItemKind = "light";
  /** To choose from these instead, whether they are on the plan or not. */
  @property({ attribute: false }) options?: readonly EntityOption[];
  @property({ attribute: false }) used: ReadonlySet<string> = new Set();
  @property({ attribute: false }) areaId: string | null = null;
  @property({ attribute: false }) selectedEntity: string | null = null;
  @property({ attribute: false }) source?: AreasHass;
  @property({ attribute: false }) texts!: AreasTexts;

  @state() private query = "";

  private areaEntityIds(areaId: string): Set<string> {
    const ids = new Set<string>();
    const settings = this.house?.areas[areaId];
    for (const light of settings?.lights ?? []) ids.add(light.entity);
    if (settings?.heating?.climate) ids.add(settings.heating.climate);
    for (const sensor of settings?.presence?.sensors ?? []) ids.add(sensor);
    const area = this.areas.find((a) => a.id === areaId);
    if (area?.temperature) ids.add(area.temperature);
    if (area?.humidity) ids.add(area.humidity);
    if (area?.occupancy) ids.add(area.occupancy);
    return ids;
  }

  private placedEntityIds(): ReadonlySet<string> {
    const placed = new Set<string>();
    for (const plan of this.house?.plans ?? []) {
      for (const item of plan.items ?? []) {
        if (item.entity && item.entity !== this.selectedEntity) placed.add(item.entity);
      }
    }
    return placed;
  }

  private belongsToArea(entityId: string, areaEntities: ReadonlySet<string>): boolean {
    if (this.areaId === null) return false;
    return areaEntities.has(entityId) || entityHaAreaId(this.source, entityId) === this.areaId;
  }

  private groupedOptions(): { readonly groups: GroupedEntities; readonly total: number } {
    const all = this.options ?? listItemEntities(this.source, this.kind);
    const q = this.query.trim().toLowerCase();
    const filtered = q
      ? all.filter((o) => o.name.toLowerCase().includes(q) || o.id.toLowerCase().includes(q))
      : all;

    const placed = this.options ? this.used : this.placedEntityIds();
    const inThisArea = this.areaId ? this.areaEntityIds(this.areaId) : new Set<string>();
    const inAreaUnplaced: EntityOption[] = [];
    const otherUnplaced: EntityOption[] = [];
    const allRemaining: EntityOption[] = [];

    for (const opt of filtered) {
      if (placed.has(opt.id)) {
        allRemaining.push(opt);
      } else if (this.belongsToArea(opt.id, inThisArea)) {
        inAreaUnplaced.push(opt);
      } else {
        otherUnplaced.push(opt);
      }
    }

    return {
      groups: { inAreaUnplaced, otherUnplaced, allRemaining },
      total: filtered.length,
    };
  }

  protected override render(): TemplateResult {
    const { texts } = this;
    const { groups, total } = this.groupedOptions();
    const areaName = this.areaId
      ? (this.areas.find((a) => a.id === this.areaId)?.name ?? this.areaId)
      : "";

    const titles = this.options
      ? { area: texts.pick_in_area, others: texts.pick_others, used: texts.pick_used }
      : { area: texts.ed_group_in_area, others: texts.ed_group_unplaced, used: texts.ed_group_all };

    let budget = MAX_RENDERED;
    const slice = (items: readonly EntityOption[]): readonly EntityOption[] => {
      if (budget <= 0) return [];
      const taken = items.slice(0, budget);
      budget -= taken.length;
      return taken;
    };

    const g1 = slice(groups.inAreaUnplaced);
    const g2 = slice(groups.otherUnplaced);
    const g3 = slice(groups.allRemaining);
    const shownCount = g1.length + g2.length + g3.length;
    const hiddenCount = Math.max(0, total - shownCount);

    return html`
      <div class="search-wrap">
        <rp-icon class="search-icon" .path=${mdiMagnify}></rp-icon>
        <input
          class="search-input"
          type="search"
          placeholder=${texts.ed_search_entities}
          aria-label=${texts.ed_search_entities}
          .value=${this.query}
          @input=${this.onSearch}
        />
      </div>
      <div class="list" role="listbox">
        ${
          total === 0
            ? html`<div class="empty-row">${texts.none}</div>`
            : html`
                ${this.renderGroup(formatText(titles.area, { area: areaName }), g1)}
                ${this.renderGroup(titles.others, g2)}
                ${this.renderGroup(titles.used, g3)}
                ${
                  hiddenCount > 0
                    ? html`<div class="empty-row">${formatText(texts.ed_more_entities, { n: hiddenCount })}</div>`
                    : nothing
                }
              `
        }
      </div>
    `;
  }

  private renderGroup(
    title: string,
    items: readonly EntityOption[],
  ): TemplateResult | typeof nothing {
    if (items.length === 0) return nothing;
    return html`
      <div class="group-head">${title}</div>
      ${items.map((opt) => {
        const isCurrent = opt.id === this.selectedEntity;
        return html`
          <button
            class="opt"
            role="option"
            aria-selected=${isCurrent}
            data-entity=${opt.id}
            @click=${this.pick}
          >
            <div class="opt-text">
              <span class="opt-name">${opt.name}</span>
              <span class="opt-id">${opt.id}</span>
            </div>
            ${isCurrent ? html`<rp-icon class="opt-check" .path=${mdiCheck}></rp-icon>` : nothing}
          </button>
        `;
      })}
    `;
  }

  private onSearch(event: Event): void {
    this.query = (event.currentTarget as HTMLInputElement).value;
  }

  private pick(event: Event): void {
    const entity = (event.currentTarget as HTMLElement).dataset["entity"];
    if (!entity) return;
    this.dispatchEvent(new CustomEvent<string>("entity-pick", { detail: entity }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-entity-picker": AreasEntityPicker;
  }
}
