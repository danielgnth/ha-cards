import {
  mdiCheck,
  mdiChevronRight,
  mdiGarage,
  mdiHomeOutline,
  mdiHomePlusOutline,
  mdiLayersPlus,
  mdiPlus,
  mdiRedo,
  mdiStairsDown,
  mdiTreeOutline,
  mdiUndo,
} from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type Building,
  type BuildingKind,
  type FloorInfo,
  type House,
  type Plan,
  roofOf,
} from "#domain";
import { buttonReset } from "#ui";
import { roofPlanId } from "./editor-types";
import { floorBeside, type NewFloor } from "./house-edits";
import { areasStyles } from "./styles";
import { type AreasTexts, formatText } from "./texts";

type AddMenuMode = "menu" | "above" | "below" | "building";

/**
 * Top bar of the floor plan editor:
 * Building > Floor switcher, Outdoors entry, "+" menu (another floor / another building),
 * plus Undo, Redo, and Done.
 */
@customElement("rp-editor-topbar")
export class AreasEditorTopbar extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
        position: relative;
        z-index: 20;
      }
      .topbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 12px;
        min-height: 48px;
        padding: 6px 12px;
        border-bottom: 1px solid var(--ba-line);
        background: var(--ba-card);
      }
      .switcher {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: 1;
        min-width: 0;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .switcher::-webkit-scrollbar {
        display: none;
      }
      .bld-group {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        padding: 2px;
        border: 1px solid var(--ba-line);
        border-radius: 18px;
        background: var(--ba-bg);
        flex: none;
      }
      .bld-name {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 28px;
        padding: 0 8px 0 10px;
        color: var(--ba-sub);
        font-size: 12px;
        font-weight: 500;
        white-space: nowrap;
        --rp-icon-size: 15px;
      }
      .bld-sep {
        color: var(--ba-sub);
        opacity: 0.45;
        --rp-icon-size: 14px;
      }
      .plan-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 28px;
        padding: 0 11px;
        border-radius: 14px;
        color: var(--ba-sub);
        font-size: 12.5px;
        font-weight: 500;
        white-space: nowrap;
        --rp-icon-size: 15px;
      }
      .plan-pill:hover {
        color: var(--ba-fg);
      }
      .plan-pill[aria-pressed="true"] {
        background: var(--ba-pri);
        color: #ffffff;
      }
      .outdoors-pill {
        border: 1px solid var(--ba-line);
        height: 32px;
        padding: 0 12px;
        border-radius: 16px;
        background: var(--ba-bg);
        flex: none;
      }
      .outdoors-pill[aria-pressed="true"] {
        border-color: var(--ba-pri);
      }
      .add-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        border: 1px solid var(--ba-line);
        border-radius: 50%;
        background: var(--ba-bg);
        color: var(--ba-fg);
        flex: none;
        --rp-icon-size: 18px;
      }
      .add-btn:hover {
        border-color: var(--ba-pri);
        color: var(--ba-pri);
      }
      .actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: none;
      }
      .icon-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        border-radius: 17px;
        background: var(--ba-soft);
        color: var(--ba-fg);
        --rp-icon-size: 18px;
      }
      .icon-btn:disabled {
        opacity: 0.35;
      }
      .popover {
        position: absolute;
        top: calc(100% + 4px);
        z-index: 40;
        min-width: 240px;
        max-width: 320px;
        padding: 10px;
        border: 1px solid var(--ba-line);
        border-radius: 12px;
        background: var(--ba-card);
      }
      .menu-item {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        padding: 8px 10px;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 500;
        --rp-icon-size: 18px;
      }
      .menu-item:hover {
        background: var(--ba-soft);
      }
      .form-stack {
        display: grid;
        gap: 8px;
      }
      .form-stack .field {
        width: 100%;
      }
      .form-actions {
        display: flex;
        justify-content: flex-end;
        gap: 6px;
        margin-top: 4px;
      }
      .ha-floors {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      @media (max-width: 600px) {
        .topbar {
          padding: 6px 8px;
          gap: 6px;
        }
        .bld-name {
          display: none;
        }
        .bld-sep {
          display: none;
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) floors: readonly FloorInfo[] = [];
  @property({ attribute: false }) activePlanId = "";
  /** The building whose roof is open instead. */
  @property({ attribute: false }) roofId?: string | undefined;
  @property({ type: Boolean }) canUndo = false;
  @property({ type: Boolean }) canRedo = false;
  @property({ attribute: false }) texts!: AreasTexts;

  @state() private menu?: AddMenuMode;
  @state() private menuLeft = 0;
  @state() private draftName = "";
  @state() private draftBuildingKind: BuildingKind = "garage";
  @state() private hasWalls = true;

  private activeBuildingId(): string | null {
    if (this.roofId) return this.roofId;
    const active = this.house.plans.find((p) => p.id === this.activePlanId);
    return active?.building ?? this.house.buildings[0]?.id ?? null;
  }

  protected override render(): TemplateResult {
    const { house, texts } = this;
    const buildings = house.buildings ?? [];
    const outdoorsPlan = house.plans.find((p) => p.building === null);
    const isOutdoorsActive =
      !this.roofId && outdoorsPlan !== undefined && outdoorsPlan.id === this.activePlanId;

    return html`
      <div class="topbar">
        <div class="switcher" role="navigation" aria-label=${texts.tab_plan}>
          ${buildings.map((building) => this.renderBuildingGroup(building))}
          <button
            class="plan-pill outdoors-pill"
            aria-pressed=${isOutdoorsActive}
            data-plan=${outdoorsPlan?.id ?? "__outdoors__"}
            @click=${this.selectPlan}
          >
            <rp-icon .path=${mdiTreeOutline}></rp-icon>
            ${texts.view_outdoors}
          </button>
          <button
            class="add-btn"
            aria-label=${texts.add}
            aria-expanded=${this.menu !== undefined}
            @click=${this.toggleAddMenu}
          >
            <rp-icon .path=${mdiPlus}></rp-icon>
          </button>
        </div>

        <div class="actions">
          <button
            class="icon-btn"
            title=${texts.undo}
            aria-label=${texts.undo}
            ?disabled=${!this.canUndo}
            @click=${this.onUndo}
          >
            <rp-icon .path=${mdiUndo}></rp-icon>
          </button>
          <button
            class="icon-btn"
            title=${texts.ed_redo}
            aria-label=${texts.ed_redo}
            ?disabled=${!this.canRedo}
            @click=${this.onRedo}
          >
            <rp-icon .path=${mdiRedo}></rp-icon>
          </button>
          <button class="btn-primary" @click=${this.onDone}>
            <rp-icon .path=${mdiCheck}></rp-icon>
            ${texts.ed_done}
          </button>
        </div>
      </div>
      ${this.menu ? this.renderPopover() : nothing}
    `;
  }

  private renderBuildingGroup(building: Building): TemplateResult | typeof nothing {
    const plans = this.house.plans
      .filter((p) => p.building === building.id)
      .sort((a, b) => a.level - b.level);
    if (plans.length === 0) return nothing;
    const icon = building.kind === "garage" ? mdiGarage : mdiHomeOutline;
    const showBuildingLabel = (this.house.buildings?.length ?? 0) > 1 || plans.length > 1;
    return html`
      <div class="bld-group">
        ${
          showBuildingLabel
            ? html`
                <span class="bld-name">
                  <rp-icon .path=${icon}></rp-icon>
                  ${building.name}
                </span>
                <rp-icon class="bld-sep" .path=${mdiChevronRight}></rp-icon>
              `
            : nothing
        }
        ${plans.map(
          (plan: Plan) => html`
            <button
              class="plan-pill"
              aria-pressed=${!this.roofId && plan.id === this.activePlanId}
              data-plan=${plan.id}
              @click=${this.selectPlan}
            >
              ${plan.name}
            </button>
          `,
        )}
        ${
          roofOf(building)
            ? html`
                <button
                  class="plan-pill"
                  aria-pressed=${building.id === this.roofId}
                  data-plan=${roofPlanId(building.id)}
                  @click=${this.selectPlan}
                >
                  ${this.texts.ed_tool_roof}
                </button>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderPopover(): TemplateResult {
    const { texts } = this;
    if (this.menu === "menu") {
      return html`
        <div class="popover" style="left:${this.menuLeft}px" role="menu">
          <button class="menu-item" role="menuitem" data-open="above" @click=${this.openSubmenu}>
            <rp-icon .path=${mdiLayersPlus}></rp-icon>
            ${texts.ed_add_above}
          </button>
          <button class="menu-item" role="menuitem" data-open="below" @click=${this.openSubmenu}>
            <rp-icon .path=${mdiStairsDown}></rp-icon>
            ${texts.ed_add_below}
          </button>
          <button class="menu-item" role="menuitem" data-open="building" @click=${this.openSubmenu}>
            <rp-icon .path=${mdiHomePlusOutline}></rp-icon>
            ${texts.ed_add_building}
          </button>
        </div>
      `;
    }
    if (this.menu === "building") return this.renderAddBuildingForm();
    return this.renderAddFloorForm();
  }

  private renderAddFloorForm(): TemplateResult {
    const { texts } = this;
    const usedFloors = new Set(this.house.plans.map((p) => p.floor).filter(Boolean));
    const available = this.floors.filter((f) => !usedFloors.has(f.id));
    const beside = floorBeside(this.house, this.activeBuildingId(), this.menu === "below");
    return html`
      <div class="popover" style="left:${this.menuLeft}px">
        <div class="form-stack">
          ${
            available.length > 0
              ? html`
                  <div class="ha-floors">
                    ${available.map(
                      (f) => html`
                        <button
                          class="chip"
                          data-floor-id=${f.id}
                          data-floor-name=${f.name}
                          @click=${this.addHaFloor}
                        >
                          <rp-icon .path=${mdiPlus}></rp-icon>${f.name}
                        </button>
                      `,
                    )}
                  </div>
                `
              : nothing
          }
          <input
            class="field"
            type="text"
            placeholder=${texts.floor_name_placeholder}
            aria-label=${texts.floor_name_placeholder}
            .value=${this.draftName}
            @input=${this.onNameInput}
            @keydown=${this.onFormKey}
          />
          ${
            beside?.walls.length
              ? html`
                  <div class="row">
                    <div class="grow">${formatText(texts.ed_copy_walls, { name: beside.name })}</div>
                    <button
                      class="sw"
                      role="switch"
                      aria-label=${formatText(texts.ed_copy_walls, { name: beside.name })}
                      aria-checked=${this.hasWalls}
                      @click=${this.toggleWalls}
                    ></button>
                  </div>
                `
              : nothing
          }
          <div class="form-actions">
            <button class="btn-ghost" @click=${this.closeMenu}>${texts.cancel}</button>
            <button
              class="btn-primary"
              ?disabled=${!this.draftName.trim()}
              @click=${this.submitForm}
            >
              ${texts.add}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private renderAddBuildingForm(): TemplateResult {
    const { texts } = this;
    const kinds: readonly (readonly [BuildingKind, string])[] = [
      ["house", texts.ed_building_house],
      ["garage", texts.ed_building_garage],
      ["shed", texts.ed_building_shed],
      ["apartment", texts.ed_building_apartment],
    ];
    return html`
      <div class="popover" style="left:${this.menuLeft}px">
        <div class="form-stack">
          <span class="seg">
            ${kinds.map(
              ([kind, label]) => html`
                <button
                  aria-pressed=${this.draftBuildingKind === kind}
                  data-kind=${kind}
                  @click=${this.pickBuildingKind}
                >
                  ${label}
                </button>
              `,
            )}
          </span>
          <input
            class="field"
            type="text"
            placeholder=${texts.ed_building_name}
            aria-label=${texts.ed_building_name}
            .value=${this.draftName}
            @input=${this.onNameInput}
            @keydown=${this.onFormKey}
          />
          <div class="form-actions">
            <button class="btn-ghost" @click=${this.closeMenu}>${texts.cancel}</button>
            <button
              class="btn-primary"
              ?disabled=${!this.draftName.trim()}
              @click=${this.submitForm}
            >
              ${texts.add}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private selectPlan(event: Event): void {
    const planId = (event.currentTarget as HTMLElement).dataset["plan"];
    if (!planId) return;
    this.menu = undefined;
    this.dispatchEvent(new CustomEvent<string>("plan-select", { detail: planId }));
  }

  private toggleAddMenu(event: Event): void {
    // Below its button, and inside of the editor on narrow screens.
    const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const own = this.getBoundingClientRect();
    this.menuLeft = Math.max(8, Math.min(button.left - own.left, own.width - 332));
    this.menu = this.menu ? undefined : "menu";
    this.draftName = "";
  }

  private openSubmenu(event: Event): void {
    const mode = (event.currentTarget as HTMLElement).dataset["open"] as AddMenuMode | undefined;
    if (!mode) return;
    this.menu = mode;
    this.hasWalls = true;
    this.draftBuildingKind = "garage";
    this.draftName = {
      menu: "",
      above: this.nameFor(floorBeside(this.house, this.activeBuildingId())),
      below: this.nameFor(floorBeside(this.house, this.activeBuildingId(), true), true),
      building: this.texts.ed_building_garage,
    }[mode];
  }

  /** The first one upstairs and the first basement have names, the others a number. */
  private nameFor(beside: Plan | undefined, isBelow = false): string {
    const { texts } = this;
    const number = Math.abs(beside?.level ?? 0) + 1;
    if (number === 1) return isBelow ? texts.ed_floor_below : texts.ed_floor_above;
    return formatText(isBelow ? texts.ed_floor_below_n : texts.ed_floor_above_n, { n: number });
  }

  private pickBuildingKind(event: Event): void {
    const kind = (event.currentTarget as HTMLElement).dataset["kind"] as BuildingKind | undefined;
    if (!kind) return;
    this.draftBuildingKind = kind;
    this.draftName = this.texts[`ed_building_${kind}`];
  }

  private toggleWalls(): void {
    this.hasWalls = !this.hasWalls;
  }

  private onNameInput(event: Event): void {
    this.draftName = (event.currentTarget as HTMLInputElement).value;
  }

  private onFormKey(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      this.submitForm();
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.closeMenu();
    }
  }

  private addHaFloor(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const name = el.dataset["floorName"]?.trim();
    if (name) this.addFloor(name, el.dataset["floorId"] ?? null);
  }

  private addFloor(name: string, floor: string | null): void {
    const detail: NewFloor = {
      name,
      floor,
      building: this.activeBuildingId(),
      isBelow: this.menu === "below",
      hasWalls: this.hasWalls,
    };
    this.menu = undefined;
    this.dispatchEvent(new CustomEvent<NewFloor>("add-floor", { detail }));
  }

  private submitForm(): void {
    const name = this.draftName.trim();
    if (!name) return;
    if (this.menu === "above" || this.menu === "below") {
      this.addFloor(name, null);
    } else if (this.menu === "building") {
      this.dispatchEvent(
        new CustomEvent("add-building", {
          detail: { name, kind: this.draftBuildingKind },
        }),
      );
    }
    this.menu = undefined;
    this.draftName = "";
  }

  private closeMenu(): void {
    this.menu = undefined;
  }

  private onUndo(): void {
    this.dispatchEvent(new CustomEvent("editor-undo"));
  }

  private onRedo(): void {
    this.dispatchEvent(new CustomEvent("editor-redo"));
  }

  private onDone(): void {
    this.menu = undefined;
    this.dispatchEvent(new CustomEvent("editor-done"));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-topbar": AreasEditorTopbar;
  }
}
