import {
  mdiBluetooth,
  mdiCctv,
  mdiCeilingLight,
  mdiCursorDefaultOutline,
  mdiDevices,
  mdiDoorOpen,
  mdiGauge,
  mdiHomeRoof,
  mdiLightbulbOutline,
  mdiMotionSensor,
  mdiOutdoorLamp,
  mdiRadar,
  mdiSofaOutline,
  mdiStairs,
  mdiTabletDashboard,
  mdiThermostat,
  mdiTreeOutline,
  mdiWall,
  mdiWindowClosedVariant,
} from "@mdi/js";
import { css, html, LitElement, nothing, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  GROUND_FILLS,
  GROUND_STROKES,
  OBJECT_SYMBOLS,
  type ObjectSymbol,
} from "#features/floorplan";
import { type AreasTexts, areasStyles } from "#shared/areas-kit";
import type { BuildingKind, ObjectKind } from "#shared/domain";
import { OBJECT_SIZES, type ObjectGroup, STAIRS } from "#shared/house";
import { buttonReset } from "#shared/ui";
import type {
  DeviceVariant,
  DoorVariant,
  EditorTool,
  EditorToolState,
  GroundDrawMode,
  GroundKind,
  RoofVariant,
  StructureVariant,
  WallVariant,
  WindowVariant,
} from "./types";

interface ToolDef {
  readonly id: EditorTool;
  readonly icon: string;
  readonly shortcut: string;
  readonly hasFlyout: boolean;
  readonly floorOnly?: boolean;
}

const TOOLS: readonly ToolDef[] = [
  { id: "select", icon: mdiCursorDefaultOutline, shortcut: "V", hasFlyout: false },
  { id: "wall", icon: mdiWall, shortcut: "W", hasFlyout: true },
  { id: "door", icon: mdiDoorOpen, shortcut: "D", hasFlyout: true, floorOnly: true },
  { id: "window", icon: mdiWindowClosedVariant, shortcut: "N", hasFlyout: true, floorOnly: true },
  { id: "structure", icon: mdiStairs, shortcut: "T", hasFlyout: true, floorOnly: true },
  { id: "device", icon: mdiLightbulbOutline, shortcut: "I", hasFlyout: true },
  { id: "furniture", icon: mdiSofaOutline, shortcut: "F", hasFlyout: true, floorOnly: true },
  { id: "outdoors", icon: mdiTreeOutline, shortcut: "O", hasFlyout: true },
  { id: "roof", icon: mdiHomeRoof, shortcut: "K", hasFlyout: true },
];

const GROUND_KINDS: readonly GroundKind[] = [
  "lawn",
  "terrace",
  "path",
  "driveway",
  "flowerbed",
  "gravel",
  "pool",
];

const INDOOR_GROUPS: readonly ObjectGroup[] = ["living", "kitchen", "bath"];
const GARAGE_EXTRAS: readonly ObjectKind[] = ["car", "bicycle", "charger", "bin"];

/** Crossed out, as architects draw it. */
const HOLE_SYMBOL: ObjectSymbol = {
  fill: "M10 10 H90 V90 H10 Z",
  detail: "M10 10 L90 90 M90 10 L10 90",
};

const renderSymbol = ({ fill, detail }: ObjectSymbol): TemplateResult => html`
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <path class="sym-fill" d=${fill} vector-effect="non-scaling-stroke"></path>
    ${detail ? svg`<path class="sym-detail" d=${detail} vector-effect="non-scaling-stroke"></path>` : nothing}
  </svg>
`;

function objectsInGroup(group: ObjectGroup): readonly ObjectKind[] {
  return (Object.keys(OBJECT_SIZES) as ObjectKind[]).filter(
    (kind) => OBJECT_SIZES[kind].group === group,
  );
}

/**
 * Left vertical tool rail (bottom scrollable bar on phones) with compact visual flyouts.
 * Shows only tools and variants that make sense on the active floor vs outdoors.
 */
@customElement("rp-editor-toolbar")
export class AreasEditorToolbar extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        position: relative;
        display: block;
        z-index: 15;
      }
      .rail {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        width: 68px;
        height: 100%;
        padding: 8px 4px;
        box-sizing: border-box;
        border-right: 1px solid var(--ba-line);
        background: var(--ba-card);
      }
      .tool-btn {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 3px;
        width: 58px;
        min-height: 50px;
        padding: 4px 2px;
        border-radius: 10px;
        color: var(--ba-sub);
        font-size: 10.5px;
        font-weight: 500;
        text-align: center;
        line-height: 1.15;
        --rp-icon-size: 20px;
      }
      .tool-btn:hover {
        background: var(--ba-soft);
        color: var(--ba-fg);
      }
      .tool-btn[aria-pressed="true"] {
        background: rgba(3, 155, 229, 0.16);
        color: var(--ba-pri);
      }
      .flyout {
        position: absolute;
        top: 8px;
        left: calc(100% + 8px);
        z-index: 30;
        width: 264px;
        max-height: calc(100vh - 180px);
        overflow-y: auto;
        padding: 10px;
        border: 1px solid var(--ba-line);
        border-radius: 12px;
        background: var(--ba-card);
      }
      .flyout.wide {
        width: 312px;
      }
      .flyout-group {
        margin-bottom: 10px;
      }
      .flyout-group:last-child {
        margin-bottom: 0;
      }
      .flyout-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 6px;
        color: var(--ba-sub);
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.02em;
      }
      .tile-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
      }
      .tile-grid.cols-2 {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .tile-grid.cols-4 {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
      .tile {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        padding: 8px 4px;
        border: 1px solid var(--ba-line);
        border-radius: 9px;
        background: var(--ba-bg);
        color: var(--ba-fg);
        font-size: 11px;
        text-align: center;
        line-height: 1.15;
        --rp-icon-size: 20px;
      }
      .tile:hover {
        border-color: var(--ba-pri);
      }
      .tile[aria-pressed="true"] {
        border-color: var(--ba-pri);
        background: rgba(3, 155, 229, 0.14);
        color: var(--ba-pri);
      }
      .tile svg {
        width: 32px;
        height: 26px;
        display: block;
      }
      .tile-label {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .sym-fill {
        fill: rgba(127, 127, 127, 0.14);
        stroke: currentColor;
        stroke-width: 1.5;
        stroke-linejoin: round;
        stroke-linecap: round;
      }
      .sym-detail {
        fill: none;
        stroke: currentColor;
        stroke-width: 1.2;
        stroke-linejoin: round;
        stroke-linecap: round;
      }
      .mode-seg {
        display: inline-flex;
        padding: 2px;
        border-radius: 12px;
        background: var(--ba-soft);
      }
      .mode-seg button {
        height: 22px;
        padding: 0 8px;
        border-radius: 10px;
        font-size: 11px;
        color: var(--ba-sub);
      }
      .mode-seg button[aria-pressed="true"] {
        background: var(--ba-pri);
        color: #ffffff;
      }
      @media (max-width: 720px) {
        .rail {
          flex-direction: row;
          width: 100%;
          height: auto;
          padding: 4px 6px;
          border-right: 0;
          border-top: 1px solid var(--ba-line);
          overflow-x: auto;
          scrollbar-width: none;
        }
        .rail::-webkit-scrollbar {
          display: none;
        }
        .tool-btn {
          flex: none;
          min-width: 56px;
          min-height: 46px;
        }
        .flyout,
        .flyout.wide {
          position: fixed;
          top: auto;
          bottom: 62px;
          left: 8px;
          right: 8px;
          width: auto;
          max-height: 46vh;
        }
      }
    `,
  ];

  @property({ attribute: false }) toolState!: EditorToolState;
  @property({ type: Boolean }) isOutdoors = false;
  @property({ attribute: false }) buildingKind?: BuildingKind | null;
  @property({ attribute: false }) texts!: AreasTexts;

  @state() private openFlyout?: EditorTool;

  get hasOpenFlyout(): boolean {
    return this.openFlyout !== undefined;
  }

  closeFlyout(): void {
    this.openFlyout = undefined;
  }

  private visibleTools(): readonly ToolDef[] {
    return TOOLS.filter((t) => !(this.isOutdoors && t.floorOnly));
  }

  protected override render(): TemplateResult {
    const tools = this.visibleTools();
    return html`
      <div class="rail" role="toolbar" aria-label=${this.texts.mode_edit}>
        ${tools.map((tool) => {
          const label =
            tool.id === "roof" ? this.texts.ed_canopy : this.texts[`ed_tool_${tool.id}`];
          const pressed = this.toolState.active === tool.id;
          return html`
            <button
              class="tool-btn"
              title="${label} (${tool.shortcut})"
              aria-pressed=${pressed}
              aria-haspopup=${tool.hasFlyout ? "true" : "false"}
              data-tool=${tool.id}
              @click=${this.onToolClick}
            >
              <rp-icon .path=${tool.icon}></rp-icon>
              <span>${label}</span>
            </button>
          `;
        })}
      </div>
      ${this.openFlyout ? this.renderFlyout(this.openFlyout) : nothing}
    `;
  }

  private renderFlyout(tool: EditorTool): TemplateResult | typeof nothing {
    switch (tool) {
      case "wall":
        return this.renderWallFlyout();
      case "door":
        return this.renderDoorFlyout();
      case "window":
        return this.renderWindowFlyout();
      case "device":
        return this.renderDeviceFlyout();
      case "structure":
        return this.renderStructureFlyout();
      case "furniture":
        return this.renderFurnitureFlyout();
      case "outdoors":
        return this.renderOutdoorsFlyout();
      case "roof":
        return this.renderRoofFlyout();
      default:
        return nothing;
    }
  }

  private renderWallFlyout(): TemplateResult {
    const { texts } = this;
    const all: readonly (readonly [WallVariant, string, boolean])[] = [
      ["outer", texts.ed_wall_outer, false],
      ["outer_rect", texts.ed_wall_outer_rect, false],
      ["inner", texts.ed_wall_inner, false],
      ["half", texts.ed_wall_half, true],
      ["railing", texts.ed_wall_railing, true],
      ["fence", texts.ed_wall_fence, true],
      ["hedge", texts.ed_wall_hedge, true],
      ["divider", texts.ed_wall_divider, false],
    ];
    const items = this.isOutdoors ? all.filter(([, , outdoorOk]) => outdoorOk) : all;
    return html`
      <div class="flyout">
        <div class="tile-grid cols-2">
          ${items.map(
            ([variant, label]) => html`
              <button
                class="tile"
                aria-pressed=${this.toolState.active === "wall" && this.toolState.wall === variant}
                data-variant=${variant}
                @click=${this.pickWall}
              >
                ${renderWallPreview(variant)}
                <span class="tile-label">${label}</span>
              </button>
            `,
          )}
        </div>
      </div>
    `;
  }

  private renderDoorFlyout(): TemplateResult {
    const { texts } = this;
    const items: readonly (readonly [DoorVariant, string])[] = [
      ["door", texts.ed_door_single],
      ["double_door", texts.ed_door_double],
      ["garage", texts.ed_door_garage],
      ["passage", texts.ed_door_passage],
    ];
    return html`
      <div class="flyout">
        <div class="tile-grid cols-2">
          ${items.map(
            ([variant, label]) => html`
              <button
                class="tile"
                aria-pressed=${this.toolState.active === "door" && this.toolState.door === variant}
                data-variant=${variant}
                @click=${this.pickDoor}
              >
                ${renderDoorPreview(variant)}
                <span class="tile-label">${label}</span>
              </button>
            `,
          )}
        </div>
      </div>
    `;
  }

  private renderWindowFlyout(): TemplateResult {
    const { texts } = this;
    const items: readonly (readonly [WindowVariant, string])[] = [
      ["single", texts.ed_window_single],
      ["double", texts.ed_window_double],
    ];
    return html`
      <div class="flyout">
        <div class="tile-grid cols-2">
          ${items.map(
            ([variant, label]) => html`
              <button
                class="tile"
                aria-pressed=${this.toolState.active === "window" && this.toolState.window === variant}
                data-variant=${variant}
                @click=${this.pickWindow}
              >
                ${renderWindowPreview(variant)}
                <span class="tile-label">${label}</span>
              </button>
            `,
          )}
        </div>
      </div>
    `;
  }

  private renderDeviceFlyout(): TemplateResult {
    const { texts } = this;
    const items: readonly (readonly [DeviceVariant, string, string])[] = [
      ["light", texts.ed_dev_light, mdiCeilingLight],
      ["spotlight", texts.ed_dev_spotlight, mdiOutdoorLamp],
      ["motion", texts.ed_dev_motion, mdiMotionSensor],
      ["presence", texts.ed_dev_presence, mdiRadar],
      ["bluetooth", texts.ed_dev_bluetooth, mdiBluetooth],
      ...(this.isOutdoors
        ? []
        : ([["thermostat", texts.ed_dev_thermostat, mdiThermostat]] as const)),
      ["sensor", texts.ed_dev_sensor, mdiGauge],
      ["camera", texts.ed_dev_camera, mdiCctv],
      ...(this.isOutdoors ? [] : ([["panel", texts.ed_dev_panel, mdiTabletDashboard]] as const)),
      ["device", texts.ed_dev_device, mdiDevices],
    ];
    return html`
      <div class="flyout">
        <div class="tile-grid">
          ${items.map(
            ([variant, label, icon]) => html`
              <button
                class="tile"
                aria-pressed=${this.toolState.active === "device" && this.toolState.device === variant}
                data-variant=${variant}
                @click=${this.pickDevice}
              >
                <rp-icon .path=${icon}></rp-icon>
                <span class="tile-label">${label}</span>
              </button>
            `,
          )}
        </div>
      </div>
    `;
  }

  private renderStructureFlyout(): TemplateResult {
    const { texts } = this;
    const others = [
      ["hole", texts.ed_hole, HOLE_SYMBOL],
      ["chimney", texts.obj_chimney, OBJECT_SYMBOLS.chimney],
    ] as const;
    return html`
      <div class="flyout">
        <div class="flyout-group">
          <div class="flyout-head">${texts.ed_tool_structure}</div>
          <div class="tile-grid">
            ${STAIRS.map((kind) => this.renderStructureTile(kind, texts[`obj_${kind}`], OBJECT_SYMBOLS[kind]))}
          </div>
        </div>
        <div class="flyout-group">
          <div class="flyout-head">${texts.ed_group_through}</div>
          <div class="tile-grid">
            ${others.map(([variant, label, symbol]) => this.renderStructureTile(variant, label, symbol))}
          </div>
        </div>
      </div>
    `;
  }

  private renderStructureTile(
    variant: StructureVariant,
    label: string,
    symbol: ObjectSymbol,
  ): TemplateResult {
    const { active, structure } = this.toolState;
    return html`
      <button
        class="tile"
        title=${label}
        aria-pressed=${active === "structure" && structure === variant}
        data-variant=${variant}
        @click=${this.pickStructure}
      >
        ${renderSymbol(symbol)}
        <span class="tile-label">${label}</span>
      </button>
    `;
  }

  private pickStructure(event: Event): void {
    const structure = (event.currentTarget as HTMLElement).dataset["variant"] as StructureVariant;
    this.openFlyout = undefined;
    this.emitToolState({ ...this.toolState, active: "structure", structure });
  }

  private renderFurnitureFlyout(): TemplateResult {
    const { texts } = this;
    const groupTitle = (g: ObjectGroup): string => texts[`ed_group_${g}`];
    return html`
      <div class="flyout wide">
        ${
          this.buildingKind === "garage"
            ? html`
                <div class="flyout-group">
                  <div class="flyout-head">${texts.ed_building_garage}</div>
                  <div class="tile-grid cols-4">
                    ${GARAGE_EXTRAS.map((kind) => this.renderObjectTile(kind, "furniture"))}
                  </div>
                </div>
              `
            : nothing
        }
        ${INDOOR_GROUPS.map(
          (group) => html`
            <div class="flyout-group">
              <div class="flyout-head">${groupTitle(group)}</div>
              <div class="tile-grid cols-4">
                ${objectsInGroup(group).map((kind) => this.renderObjectTile(kind, "furniture"))}
              </div>
            </div>
          `,
        )}
      </div>
    `;
  }

  private renderOutdoorsFlyout(): TemplateResult {
    const { texts, toolState } = this;
    if (!this.isOutdoors) {
      return html`
        <div class="flyout">
          <div class="tile-grid cols-2">
            <button
              class="tile"
              aria-pressed=${toolState.active === "outdoors" && toolState.outdoors.kind === "balcony"}
              @click=${this.pickBalcony}
            >
              ${renderBalconyPreview()}
              <span class="tile-label">${texts.ed_ground_balcony}</span>
            </button>
          </div>
        </div>
      `;
    }

    const drawMode: GroundDrawMode =
      toolState.outdoors.kind === "ground" ? toolState.outdoors.mode : "rect";
    const gardenObjects = objectsInGroup("garden");

    return html`
      <div class="flyout wide">
        <div class="flyout-group">
          <div class="flyout-head">
            <span>${texts.ed_group_grounds}</span>
            <span class="mode-seg">
              <button
                aria-pressed=${drawMode === "rect"}
                data-draw-mode="rect"
                @click=${this.pickGroundMode}
              >
                ${texts.ed_draw_rect}
              </button>
              <button
                aria-pressed=${drawMode === "poly"}
                data-draw-mode="poly"
                @click=${this.pickGroundMode}
              >
                ${texts.ed_draw_poly}
              </button>
            </span>
          </div>
          <div class="tile-grid cols-4">
            ${GROUND_KINDS.map((ground) => {
              const active =
                toolState.active === "outdoors" &&
                toolState.outdoors.kind === "ground" &&
                toolState.outdoors.ground === ground;
              return html`
                <button
                  class="tile"
                  aria-pressed=${active}
                  data-ground=${ground}
                  @click=${this.pickGround}
                >
                  <svg viewBox="0 0 36 26" aria-hidden="true">
                    <rect
                      x="4"
                      y="4"
                      width="28"
                      height="18"
                      rx="3"
                      fill=${GROUND_FILLS[ground]}
                      stroke=${GROUND_STROKES[ground]}
                      stroke-width="1.5"
                    ></rect>
                  </svg>
                  <span class="tile-label">${texts[`ed_ground_${ground}`]}</span>
                </button>
              `;
            })}
            <button
              class="tile"
              title=${texts.ed_ground_height}
              aria-pressed=${toolState.active === "outdoors" && toolState.outdoors.kind === "height"}
              @click=${this.pickHeight}
            >
              ${renderHeightPreview()}
              <span class="tile-label">${texts.ed_ground_height_short}</span>
            </button>
          </div>
        </div>

        <div class="flyout-group">
          <div class="flyout-head">${texts.ed_group_garden}</div>
          <div class="tile-grid cols-4">
            ${gardenObjects.map((kind) => this.renderObjectTile(kind, "outdoors"))}
          </div>
        </div>
      </div>
    `;
  }

  private renderRoofFlyout(): TemplateResult {
    const { texts } = this;
    const items: readonly (readonly [RoofVariant, string])[] = [
      ["porch", texts.ed_roof_porch],
      ["carport", texts.ed_roof_carport],
    ];
    return html`
      <div class="flyout">
        <div class="tile-grid cols-2">
          ${items.map(
            ([variant, label]) => html`
              <button
                class="tile"
                aria-pressed=${this.toolState.active === "roof" && this.toolState.roof === variant}
                data-variant=${variant}
                @click=${this.pickRoof}
              >
                ${renderRoofPreview(variant)}
                <span class="tile-label">${label}</span>
              </button>
            `,
          )}
        </div>
      </div>
    `;
  }

  private renderObjectTile(kind: ObjectKind, scope: "furniture" | "outdoors"): TemplateResult {
    const sym = OBJECT_SYMBOLS[kind];
    const active =
      scope === "furniture"
        ? this.toolState.active === "furniture" && this.toolState.furniture === kind
        : this.toolState.active === "outdoors" &&
          this.toolState.outdoors.kind === "object" &&
          this.toolState.outdoors.object === kind;
    const label = this.texts[`obj_${kind}`];
    return html`
      <button
        class="tile"
        title=${label}
        aria-pressed=${active}
        data-object=${kind}
        data-scope=${scope}
        @click=${this.pickObject}
      >
        ${renderSymbol(sym)}
        <span class="tile-label">${label}</span>
      </button>
    `;
  }

  private emitToolState(next: EditorToolState): void {
    this.dispatchEvent(new CustomEvent<EditorToolState>("tool-change", { detail: next }));
  }

  private onToolClick(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["tool"] as EditorTool | undefined;
    if (!id) return;
    const def = TOOLS.find((t) => t.id === id);
    if (!def) return;

    this.openFlyout = def.hasFlyout && this.openFlyout !== id ? id : undefined;
    this.emitToolState(this.nextToolState(id));
  }

  private nextToolState(id: EditorTool): EditorToolState {
    if (id === "outdoors") {
      if (!this.isOutdoors)
        return { ...this.toolState, active: "outdoors", outdoors: { kind: "balcony" } };
      if (this.toolState.outdoors.kind === "balcony") {
        return {
          ...this.toolState,
          active: "outdoors",
          outdoors: { kind: "ground", ground: "lawn", mode: "rect" },
        };
      }
    }
    if (
      id === "wall" &&
      this.isOutdoors &&
      !["half", "railing", "fence", "hedge"].includes(this.toolState.wall)
    ) {
      return { ...this.toolState, active: "wall", wall: "fence" };
    }
    return { ...this.toolState, active: id };
  }

  private pickWall(event: Event): void {
    const variant = (event.currentTarget as HTMLElement).dataset["variant"] as
      | WallVariant
      | undefined;
    if (!variant) return;
    this.openFlyout = undefined;
    this.emitToolState({ ...this.toolState, active: "wall", wall: variant });
  }

  private pickDoor(event: Event): void {
    const variant = (event.currentTarget as HTMLElement).dataset["variant"] as
      | DoorVariant
      | undefined;
    if (!variant) return;
    this.openFlyout = undefined;
    this.emitToolState({ ...this.toolState, active: "door", door: variant });
  }

  private pickWindow(event: Event): void {
    const variant = (event.currentTarget as HTMLElement).dataset["variant"] as
      | WindowVariant
      | undefined;
    if (!variant) return;
    this.openFlyout = undefined;
    this.emitToolState({ ...this.toolState, active: "window", window: variant });
  }

  private pickDevice(event: Event): void {
    const variant = (event.currentTarget as HTMLElement).dataset["variant"] as
      | DeviceVariant
      | undefined;
    if (!variant) return;
    this.openFlyout = undefined;
    this.emitToolState({ ...this.toolState, active: "device", device: variant });
  }

  private pickObject(event: Event): void {
    const el = event.currentTarget as HTMLElement;
    const kind = el.dataset["object"] as ObjectKind | undefined;
    const scope = el.dataset["scope"];
    if (!kind) return;
    this.openFlyout = undefined;
    if (scope === "outdoors") {
      this.emitToolState({
        ...this.toolState,
        active: "outdoors",
        outdoors: { kind: "object", object: kind },
      });
    } else {
      this.emitToolState({ ...this.toolState, active: "furniture", furniture: kind });
    }
  }

  private pickBalcony(): void {
    this.openFlyout = undefined;
    this.emitToolState({
      ...this.toolState,
      active: "outdoors",
      outdoors: { kind: "balcony" },
    });
  }

  private pickHeight(): void {
    this.openFlyout = undefined;
    this.emitToolState({ ...this.toolState, active: "outdoors", outdoors: { kind: "height" } });
  }

  private pickGround(event: Event): void {
    const ground = (event.currentTarget as HTMLElement).dataset["ground"] as GroundKind | undefined;
    if (!ground) return;
    const mode: GroundDrawMode =
      this.toolState.outdoors.kind === "ground" ? this.toolState.outdoors.mode : "rect";
    this.openFlyout = undefined;
    this.emitToolState({
      ...this.toolState,
      active: "outdoors",
      outdoors: { kind: "ground", ground, mode },
    });
  }

  private pickGroundMode(event: Event): void {
    const mode = (event.currentTarget as HTMLElement).dataset["drawMode"] as
      | GroundDrawMode
      | undefined;
    if (!mode) return;
    const ground: GroundKind =
      this.toolState.outdoors.kind === "ground" ? this.toolState.outdoors.ground : "lawn";
    this.emitToolState({
      ...this.toolState,
      active: "outdoors",
      outdoors: { kind: "ground", ground, mode },
    });
  }

  private pickRoof(event: Event): void {
    const variant = (event.currentTarget as HTMLElement).dataset["variant"] as
      | RoofVariant
      | undefined;
    if (!variant) return;
    this.openFlyout = undefined;
    this.emitToolState({ ...this.toolState, active: "roof", roof: variant });
  }
}

function renderWallPreview(variant: WallVariant): TemplateResult {
  if (variant === "outer_rect") {
    return html`<svg viewBox="0 0 36 26" aria-hidden="true">
      <rect x="6" y="4" width="24" height="18" fill="none" stroke="currentColor" stroke-width="3"></rect>
    </svg>`;
  }
  if (variant === "divider") {
    return html`<svg viewBox="0 0 36 26" aria-hidden="true">
      <line x1="5" y1="13" x2="31" y2="13" stroke="currentColor" stroke-width="1.6" stroke-dasharray="4 3"></line>
    </svg>`;
  }
  if (variant === "hedge") {
    return html`<svg viewBox="0 0 36 26" aria-hidden="true">
      <line x1="5" y1="13" x2="31" y2="13" stroke="#539359" stroke-width="7" stroke-linecap="round"></line>
    </svg>`;
  }
  const strokeW =
    variant === "outer" ? 5 : variant === "inner" ? 2.6 : variant === "half" ? 2.2 : 1.4;
  const dash = variant === "railing" ? "3 2" : variant === "fence" ? "5 2" : "";
  return html`<svg viewBox="0 0 36 26" aria-hidden="true">
    <line x1="5" y1="13" x2="31" y2="13" stroke="currentColor" stroke-width=${strokeW} stroke-dasharray=${dash} stroke-linecap="round"></line>
  </svg>`;
}

function renderDoorPreview(variant: DoorVariant): TemplateResult {
  if (variant === "passage") {
    return html`<svg viewBox="0 0 36 26" aria-hidden="true">
      <line x1="4" y1="13" x2="11" y2="13" stroke="currentColor" stroke-width="3"></line>
      <line x1="25" y1="13" x2="32" y2="13" stroke="currentColor" stroke-width="3"></line>
      <line x1="12" y1="13" x2="24" y2="13" stroke="currentColor" stroke-width="1" stroke-dasharray="2 2" opacity="0.5"></line>
    </svg>`;
  }
  if (variant === "garage") {
    return html`<svg viewBox="0 0 36 26" aria-hidden="true">
      <rect x="6" y="7" width="24" height="12" fill="none" stroke="currentColor" stroke-width="1.6"></rect>
      <line x1="6" y1="11" x2="30" y2="11" stroke="currentColor" stroke-width="1"></line>
      <line x1="6" y1="15" x2="30" y2="15" stroke="currentColor" stroke-width="1"></line>
    </svg>`;
  }
  if (variant === "double_door") {
    return html`<svg viewBox="0 0 36 26" aria-hidden="true">
      <line x1="6" y1="19" x2="6" y2="9" stroke="currentColor" stroke-width="1.8"></line>
      <line x1="30" y1="19" x2="30" y2="9" stroke="currentColor" stroke-width="1.8"></line>
      <path d="M6 9 A10 10 0 0 1 18 19" fill="none" stroke="currentColor" stroke-width="1" opacity="0.6"></path>
      <path d="M30 9 A10 10 0 0 0 18 19" fill="none" stroke="currentColor" stroke-width="1" opacity="0.6"></path>
    </svg>`;
  }
  return html`<svg viewBox="0 0 36 26" aria-hidden="true">
    <line x1="10" y1="20" x2="10" y2="6" stroke="currentColor" stroke-width="2"></line>
    <path d="M10 6 A14 14 0 0 1 24 20" fill="none" stroke="currentColor" stroke-width="1.2" opacity="0.6"></path>
  </svg>`;
}

function renderWindowPreview(variant: WindowVariant): TemplateResult {
  return html`<svg viewBox="0 0 36 26" aria-hidden="true">
    <rect x="5" y="9" width="26" height="8" fill="none" stroke="currentColor" stroke-width="1.6"></rect>
    <line x1="5" y1="13" x2="31" y2="13" stroke="currentColor" stroke-width="1"></line>
    ${variant === "double" ? svg`<line x1="18" y1="9" x2="18" y2="17" stroke="currentColor" stroke-width="1.6"></line>` : nothing}
  </svg>`;
}

function renderBalconyPreview(): TemplateResult {
  return html`<svg viewBox="0 0 36 26" aria-hidden="true">
    <line x1="5" y1="7" x2="31" y2="7" stroke="currentColor" stroke-width="3"></line>
    <path d="M7 7 V20 H29 V7" fill="rgba(150,140,126,0.2)" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3 2"></path>
  </svg>`;
}

/** A slope from the side, with a mark on it. */
function renderHeightPreview(): TemplateResult {
  return html`<svg viewBox="0 0 36 26" aria-hidden="true">
    <path d="M3 21 C12 21 16 13 33 12" fill="none" stroke="#7f9d70" stroke-width="2"></path>
    <path d="M18 3 L22 10 H14 Z" fill="currentColor"></path>
  </svg>`;
}

/** From the side: above a door, or on posts. */
function renderRoofPreview(variant: RoofVariant): TemplateResult {
  const path =
    variant === "porch"
      ? "M8 3 V23 M8 6 L28 12 M14 23 V13 H22 V23"
      : "M4 7 H32 M7 7 V23 M29 7 V23 M12 21 V17 L15 13 H21 L24 17 V21 Z";
  return html`<svg viewBox="0 0 36 26" aria-hidden="true">
    <path d=${path} fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"></path>
  </svg>`;
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-toolbar": AreasEditorToolbar;
  }
}
