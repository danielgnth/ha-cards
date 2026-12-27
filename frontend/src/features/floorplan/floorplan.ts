import { css, html, LitElement, nothing, type PropertyValues, svg, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type {
  AreaGroup,
  AreaInfo,
  EntityStates,
  Plan,
  PlanHouse,
  PlanItem,
  PlanObject,
  PlanRoom,
  RoomKind,
  RoomSummary,
  Wall,
} from "#shared/domain";
import {
  type Box,
  type BuildingSilhouette,
  buildingSilhouettes,
  type Chimney,
  chimneysOn,
  detectorConeOutline,
  GROUNDS,
  type IconClusterPlacement,
  ITEM_SIZES,
  isIndoorRoom,
  isOutdoorsPlan,
  type OpeningGeometry,
  openingIconPlacements,
  outlinePointsAttr,
  type PlanViewTarget,
  planOpenings,
  polygonBounds,
  type RoomLabelPlacement,
  resolveRadarTargets,
  resolveTrackerPlacements,
  roomLabelPlacements,
  stacked,
  type TrackerPlacement,
  viewBounds,
} from "#shared/house";
import { buttonReset, type IconPath, tokens } from "#shared/ui";
import { contactIconPath, FLOORPLAN_ICONS, itemIcon, resolveIcon } from "./icons";
import { type LightReader, lightBinding } from "./light-binding";
import {
  across,
  down,
  houseGlowOf,
  type LightGlow,
  localClipPolygon,
  percent,
  placeBox,
} from "./place";
import {
  renderBuildingSilhouetteSvg,
  renderChimneySvg,
  renderGroundSvg,
  renderHoleSvg,
  renderObjectSvg,
  renderOpeningRotated,
  renderWallSvg,
} from "./render-svg";
import {
  isAlarmArmed,
  isContactOpen,
  isItemActive,
  isOpeningOpen,
  roomLiveState,
  shutterClosedPercent,
  trackerInitials,
} from "./state";

export interface FloorplanLayers {
  readonly lights: boolean;
  readonly climate: boolean;
  readonly openings: boolean;
  readonly presence: boolean;
}

export type FloorplanSelection =
  | { readonly kind: "area"; readonly id: string; readonly roomId?: string }
  | { readonly kind: "group"; readonly id: string }
  | { readonly kind: "opening"; readonly id: string }
  | { readonly kind: "light"; readonly entity: string }
  | { readonly kind: "item"; readonly id: string };

export const ALL_LAYERS: FloorplanLayers = {
  lights: true,
  climate: true,
  openings: true,
  presence: true,
};

interface PreparedLight {
  readonly item: PlanItem;
  readonly entity: string;
  readonly glow: LightGlow;
}

interface PreparedPlan {
  readonly plan: Plan;
  readonly bounds: Box;
  readonly isOutdoors: boolean;
  readonly grounds: readonly PlanRoom[];
  readonly indoorRooms: readonly PlanRoom[];
  readonly walls: readonly Wall[];
  readonly holes: readonly PlanRoom[];
  readonly chimneys: readonly Chimney[];
  readonly objects: readonly PlanObject[];
  readonly silhouettes: readonly BuildingSilhouette[];
  readonly openings: readonly OpeningGeometry[];
  readonly iconClusters: readonly IconClusterPlacement[];
  readonly labels: readonly RoomLabelPlacement[];
  readonly lights: readonly PreparedLight[];
  readonly otherItems: readonly PlanItem[];
}

const RING_RADIUS = 10.2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const GROUND_ORDER: ReadonlyMap<RoomKind, number> = new Map(GROUNDS.map((k, i) => [k, i]));

/**
 * Draws a live floor plan from `House`, `AreaInfo[]` and entity states.
 * Used both on wall displays (`rp-area-plan`) and on the Better Areas Live page.
 * Geometry is computed once per plan/view so live state changes never measure layout.
 */
@customElement("rp-floorplan")
export class FloorplanElement extends LitElement {
  static override styles = [
    tokens,
    buttonReset,
    css`
      :host {
        display: block;
        --fp-bg: var(--primary-background-color, #111111);
        --fp-room: var(--ha-card-background, var(--card-background-color, #1c1c1c));
        --fp-border: var(--divider-color, #2b2b2b);
        --fp-text: var(--primary-text-color, #e1e1e1);
        --fp-sub: var(--secondary-text-color, #9b9b9b);
        /* Without transparency, or corners would be darker where two walls meet. */
        --fp-wall-outer: #868a92;
        --fp-wall-inner: #8f939b;
        --fp-wall-soft: #9a9ea6;
        --fp-hedge: #5f8f63;
        --fp-obj-fill: rgba(127, 127, 127, 0.08);
        --fp-obj-stroke: rgba(138, 142, 150, 0.32);
        --fp-badge-bg: var(--ha-card-background, var(--card-background-color, #232323));
        --fp-dot-bg: var(--ha-card-background, var(--card-background-color, #2c2c2c));
      }
      .frame {
        position: relative;
        overflow: hidden;
        border: 1px solid var(--fp-border);
        border-radius: 12px;
        background: var(--fp-bg);
        color: var(--fp-text);
        user-select: none;
        -webkit-user-select: none;
      }
      .ratio {
        padding-top: var(--ratio);
      }
      .layer {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
      }
      .svg-layer {
        pointer-events: none;
      }
      .glow-layer {
        pointer-events: none;
        overflow: hidden;
      }
      .glow,
      .glow > div,
      .glow-color {
        position: absolute;
        inset: 0;
      }
      .glow {
        opacity: 0;
        transition: opacity 180ms ease-in-out;
      }
      .glow-color {
        background: var(--glow-color);
      }
      .room-fill {
        fill: var(--fp-room);
      }
      .silhouette-fill {
        fill: var(--fp-room);
        fill-opacity: 0.72;
      }
      .fp-obj-fill {
        fill: var(--fp-obj-fill);
        stroke: var(--fp-obj-stroke);
        stroke-width: 1;
        stroke-linejoin: round;
        stroke-linecap: round;
      }
      .fp-obj-detail {
        fill: none;
        stroke: var(--fp-obj-stroke);
        stroke-width: 0.9;
        stroke-linejoin: round;
        stroke-linecap: round;
      }
      .wall-line {
        stroke: var(--fp-wall-inner);
        stroke-linecap: round;
      }
      .wall-line.straight {
        stroke-linecap: square;
      }
      .wall-outer {
        stroke: var(--fp-wall-outer);
      }
      .wall-half,
      .wall-railing,
      .wall-fence {
        stroke: var(--fp-wall-soft);
      }
      .wall-hedge {
        stroke: var(--fp-hedge);
      }
      .opening-gap {
        fill: var(--fp-room);
      }
      .sash {
        transition: opacity 180ms ease-in-out;
      }
      .sash-leaf {
        stroke-width: 0.06;
        stroke-linecap: round;
        fill: none;
      }
      .sash-arc {
        stroke-width: 0.03;
        stroke-opacity: 0.45;
        fill: none;
      }
      .detector-cone {
        fill: var(--rp-accent, #009ac7);
        fill-opacity: 0.14;
        stroke: var(--rp-accent, #009ac7);
        stroke-opacity: 0.42;
        stroke-width: 1.2;
      }
      .detector-cone.active {
        fill: #4caf7a;
        fill-opacity: 0.18;
        stroke: #4caf7a;
        stroke-opacity: 0.55;
      }
      .radar-dot {
        fill: #4caf7a;
        stroke: #ffffff;
        stroke-width: 1.4;
      }
      .room-hit {
        position: absolute;
        z-index: 4;
      }
      .room-hit:focus-visible {
        outline: 2px solid var(--rp-accent, #009ac7);
        outline-offset: -2px;
      }
      .room-label {
        position: absolute;
        z-index: 4;
        transform: translate(-50%, -50%);
        max-width: var(--label-max);
        text-align: center;
        pointer-events: none;
        line-height: 1.25;
      }
      .room-name {
        display: block;
        color: var(--fp-text);
        font-size: 13px;
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .room-label.compact .room-name {
        font-size: 11px;
      }
      .room-climate {
        display: block;
        color: var(--fp-sub);
        font-size: 11.5px;
        font-weight: 400;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .room-label.compact .room-climate {
        font-size: 10px;
      }
      .building-label {
        position: absolute;
        z-index: 4;
        transform: translate(-50%, -50%);
        color: var(--fp-sub);
        font-size: 12px;
        font-weight: 500;
        pointer-events: none;
        white-space: nowrap;
      }
      .presence {
        position: absolute;
        z-index: 4;
        transform: translate(-50%, -50%);
        color: #4caf7a;
        pointer-events: none;
        opacity: 0;
        transition: opacity 180ms ease-in-out;
        --rp-icon-size: 16px;
      }
      .presence.on {
        opacity: 1;
      }
      .tracker-badge {
        position: absolute;
        z-index: 5;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        transform: translate(-50%, -50%);
        border: 1.5px solid var(--rp-accent, #009ac7);
        border-radius: 50%;
        background: var(--fp-badge-bg);
        color: var(--fp-text);
        font-size: 10px;
        font-weight: 600;
        pointer-events: none;
        --rp-icon-size: 14px;
      }
      .opening-hit {
        position: absolute;
        z-index: 5;
        min-width: 40px;
        min-height: 40px;
        transform: translate(-50%, -50%);
        border-radius: 8px;
      }
      .opening-hit:focus-visible {
        outline: 2px solid var(--rp-accent, #009ac7);
      }
      .badge-cluster {
        position: absolute;
        z-index: 5;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        min-width: 40px;
        min-height: 40px;
        transform: translate(-50%, -50%);
        border-radius: 20px;
      }
      .badge-cluster.vertical {
        flex-direction: column;
      }
      .badge {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        flex: none;
      }
      .badge svg {
        width: 24px;
        height: 24px;
        display: block;
      }
      .light-btn,
      .item-btn {
        position: absolute;
        z-index: 6;
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 40px;
        min-height: 40px;
        transform: translate(-50%, -50%);
        border-radius: 50%;
      }
      .light-dot {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 30px;
        height: 30px;
        border: 1px solid var(--fp-border);
        border-radius: 50%;
        background: var(--fp-dot-bg);
        color: var(--fp-sub);
        transition: transform 180ms ease-in-out;
        --rp-icon-size: 18px;
      }
      .light-btn.on .light-dot {
        border-color: transparent;
        background: #3a3020;
        color: var(--light-color);
      }
      .light-btn:active .light-dot {
        transform: scale(1.15);
      }
      .item-dot {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        border: 1px solid var(--fp-border);
        border-radius: 50%;
        background: var(--fp-dot-bg);
        color: var(--fp-sub);
        --rp-icon-size: 14px;
      }
      .item-btn.active .item-dot {
        border-color: #4caf7a;
        color: #4caf7a;
      }
      .selection-layer {
        z-index: 7;
        pointer-events: none;
      }
      .empty {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 200px;
        color: var(--fp-sub);
        font-size: 14px;
      }
      @media (max-width: 600px) {
        .badge,
        .badge svg {
          width: 20px;
          height: 20px;
        }
        .badge-cluster {
          gap: 3px;
        }
        .room-name {
          font-size: 11px;
        }
        .room-climate {
          font-size: 9.5px;
        }
        .room-target {
          display: none;
        }
        .presence {
          --rp-icon-size: 12px;
        }
        .light-dot {
          width: 24px;
          height: 24px;
          --rp-icon-size: 14px;
        }
      }
    `,
  ];

  @property({ attribute: false }) lightReader?: LightReader;
  @property({ attribute: false }) house!: PlanHouse & { readonly groups?: readonly AreaGroup[] };
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  /** Paths of icons by entity, for displays, which cannot ask for them by name. */
  @property({ attribute: false }) icons: Readonly<Partial<Record<string, string>>> = {};
  /** What displays on the walls can show. Only the page of the house places them. */
  @property({ attribute: false }) panels: readonly RoomSummary[] = [];
  @property({ attribute: false }) view!: PlanViewTarget;
  @property({ attribute: false }) layers: FloorplanLayers = ALL_LAYERS;
  @property({ attribute: false }) selected?: FloorplanSelection | undefined;
  @property({ type: String }) temperatureUnit = "°C";

  private prepared?: PreparedPlan;
  private preparedKey?: {
    readonly house: PlanHouse;
    readonly view: PlanViewTarget;
  };
  private areasById: ReadonlyMap<string, AreaInfo> = new Map();

  get currentBounds(): Box | undefined {
    return this.prepared?.bounds;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has("areas")) {
      this.areasById = new Map(this.areas.map((area) => [area.id, area]));
    }
    if (
      this.preparedKey?.house === this.house &&
      samePlanView(this.preparedKey?.view, this.view) &&
      this.prepared
    ) {
      return;
    }
    this.preparedKey = { house: this.house, view: this.view };
    this.prepared = this.prepare();
  }

  private prepareItems(
    plan: Plan,
    bounds: Box,
  ): { readonly lights: readonly PreparedLight[]; readonly otherItems: readonly PlanItem[] } {
    const lights: PreparedLight[] = [];
    const otherItems: PlanItem[] = [];
    for (const item of plan.items ?? []) {
      if (item.kind === "light") {
        if (!item.entity) continue;
        lights.push({
          item,
          entity: item.entity,
          glow: houseGlowOf(item, plan, this.house.openings, bounds, this.house),
        });
      } else if (item.entity || item.panel) {
        otherItems.push(item);
      }
    }
    return { lights, otherItems };
  }

  private prepare(): PreparedPlan | undefined {
    const { house, view } = this;
    if (!house || !view) return undefined;
    const plan = house.plans.find(({ id }) => id === view.planId);
    if (!plan) return undefined;

    const bounds = viewBounds(plan, view, house, false);
    const outdoors = view.kind === "outdoors" || isOutdoorsPlan(plan);
    const rooms = plan.rooms ?? [];
    const grounds = rooms
      .filter((r) => !isIndoorRoom(r) && r.kind !== "hole")
      .sort((a, b) => (GROUND_ORDER.get(a.kind) ?? 0) - (GROUND_ORDER.get(b.kind) ?? 0));
    const indoorRooms = rooms.filter(isIndoorRoom);
    const openings = planOpenings(plan, house.openings);
    const alarmEnabled = house.plugins.includes("alarm");
    const iconClusters = openingIconPlacements(plan, house.openings, { alarmEnabled });
    const { lights, otherItems } = this.prepareItems(plan, bounds);
    const silhouettes = outdoors ? buildingSilhouettes(house) : [];

    return {
      plan,
      bounds,
      isOutdoors: outdoors,
      grounds,
      indoorRooms,
      walls: plan.walls ?? [],
      holes: rooms.filter(({ kind }) => kind === "hole"),
      chimneys: chimneysOn(house, plan),
      objects: stacked(plan.objects ?? []),
      silhouettes,
      openings,
      iconClusters,
      labels: roomLabelPlacements(plan, iconClusters, silhouettes),
      lights,
      otherItems,
    };
  }

  protected override render(): TemplateResult {
    const { prepared } = this;
    if (!prepared) {
      return html`<div class="frame"><div class="empty">No floor plan</div></div>`;
    }
    const { bounds } = prepared;
    const plugins = this.house.plugins;
    const showLights = this.layers.lights && plugins.includes("lights");
    const showClimate = this.layers.climate;
    const showOpenings = this.layers.openings && plugins.includes("openings");
    const showPresence = this.layers.presence && plugins.includes("presence");
    const alarmEnabled = plugins.includes("alarm");
    const armed = alarmEnabled && isAlarmArmed(this.house, this.states);
    const viewBox = `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`;
    const trackers = showPresence
      ? resolveTrackerPlacements(
          this.house,
          prepared.plan,
          prepared.labels,
          this.areas,
          this.states,
        )
      : [];

    return html`
      <div class="frame" @click=${this.tapBackground}>
        <div class="ratio" style="--ratio:${percent(bounds.height / bounds.width)}"></div>

        ${this.renderBaseSvg(prepared, viewBox)}
        ${showLights ? this.renderGlows(prepared.lights) : nothing}
        ${this.renderWallsAndOpeningsSvg(prepared, viewBox, showOpenings, alarmEnabled, armed, showPresence)}

        ${this.renderRoomButtons(prepared)}
        ${this.renderBuildingLabels(prepared)}
        ${this.renderRoomLabels(prepared, showClimate, showPresence)}
        ${this.renderTrackers(trackers, bounds)}
        ${this.renderOpeningInteractions(prepared, showOpenings, alarmEnabled, armed)}
        ${showLights ? this.renderLightButtons(prepared) : nothing}
        ${this.renderOtherItemButtons(prepared, showPresence)}
        ${this.renderSelection(prepared, viewBox)}
      </div>
    `;
  }

  private renderBaseSvg(prepared: PreparedPlan, viewBox: string): TemplateResult {
    return html`
      <svg class="layer svg-layer" viewBox=${viewBox} aria-hidden="true">
        ${prepared.grounds.map((room) => renderGroundSvg(room, prepared.plan))}
        ${prepared.silhouettes.map((sil) => renderBuildingSilhouetteSvg(sil))}
        ${prepared.indoorRooms.map(
          (room) =>
            svg`<polygon class="room-fill" points=${outlinePointsAttr(room.outline)}></polygon>`,
        )}
        ${prepared.holes.map(renderHoleSvg)}
        ${prepared.objects.map((obj) => renderObjectSvg(obj, true))}
        ${prepared.chimneys.map((chimney) => renderChimneySvg(chimney))}
      </svg>
    `;
  }

  private renderGlows(lights: readonly PreparedLight[]): TemplateResult {
    return html`
      <div class="layer glow-layer" aria-hidden="true">
        ${lights.map(({ entity, glow }) =>
          lightBinding(
            entity,
            this.states,
            this.lightReader,
            (live) => html`
            <div class="glow" style="opacity:${live.isOn ? live.opacity : 0}">
              <div style=${glow.reach}>
                <div class="glow-color" style="${glow.sides};--glow-color:${live.color}"></div>
              </div>
            </div>
          `,
          ),
        )}
      </div>
    `;
  }

  private renderWallsAndOpeningsSvg(
    prepared: PreparedPlan,
    viewBox: string,
    showOpenings: boolean,
    alarmEnabled: boolean,
    armed: boolean,
    showPresence: boolean,
  ): TemplateResult {
    return html`
      <svg class="layer svg-layer" viewBox=${viewBox} aria-hidden="true">
        ${prepared.walls.map((wall) => renderWallSvg(wall, false))}
        ${prepared.openings.map((geom) => {
          const open = isContactOpen(geom.opening.contact, this.states);
          const isAlarmed = showOpenings && alarmEnabled && Boolean(geom.opening.is_alarmed);
          return renderOpeningRotated(
            geom,
            open,
            showOpenings,
            isAlarmed,
            armed,
            isContactOpen(geom.opening.second_contact, this.states),
          );
        })}
        ${showPresence ? this.renderDetectorVisuals(prepared) : nothing}
      </svg>
    `;
  }

  private renderDetectorVisuals(prepared: PreparedPlan) {
    const items = prepared.otherItems.filter(
      (i) => i.kind === "motion" || i.kind === "presence" || i.kind === "bluetooth",
    );
    if (items.length === 0) return nothing;
    return items.map((item) => {
      const active = isItemActive(item, this.states);
      const isSelected = this.selected?.kind === "item" && this.selected.id === item.id;
      const dots = item.kind === "presence" ? resolveRadarTargets(item, this.states) : [];
      return svg`
        ${isSelected ? this.renderReachShape(item, prepared, active) : nothing}
        ${dots.map(
          (dot) => svg`<circle
            class="radar-dot"
            cx=${dot.x}
            cy=${dot.y}
            r="0.16"
            vector-effect="non-scaling-stroke"
          ></circle>`,
        )}
      `;
    });
  }

  private renderReachShape(item: PlanItem, prepared: PreparedPlan, active: boolean) {
    const cls = active ? "detector-cone active" : "detector-cone";
    if (item.kind === "bluetooth") {
      const r = item.reach ?? ITEM_SIZES.bluetooth.reach ?? 7;
      return svg`<circle
        class=${cls}
        cx=${item.x}
        cy=${item.y}
        r=${r}
        vector-effect="non-scaling-stroke"
      ></circle>`;
    }
    const pts = detectorConeOutline(
      item,
      prepared.plan,
      this.house.openings,
      prepared.bounds,
      this.house,
    );
    const attr = pts.map(([x, y]) => `${x},${y}`).join(" ");
    return svg`<polygon class=${cls} points=${attr} vector-effect="non-scaling-stroke"></polygon>`;
  }

  private renderRoomButtons(prepared: PreparedPlan): TemplateResult {
    const rooms = [...prepared.grounds, ...prepared.indoorRooms].filter(
      (r) => (r.outline?.length ?? 0) >= 3 && (r.area !== null || Boolean(r.name?.trim())),
    );
    return html`
      ${rooms.map((room) => {
        const box = polygonBounds(room.outline);
        if (!box) return nothing;
        const area = room.area ? this.areasById.get(room.area) : undefined;
        const label = area?.name ?? room.name ?? room.area ?? "";
        const style = `${placeBox(box, prepared.bounds)};clip-path:${localClipPolygon(room.outline, box)}`;
        return html`
          <button
            class="room-hit"
            style=${style}
            aria-label=${label}
            data-area=${room.area ?? ""}
            data-room=${room.id}
            @click=${this.tapRoom}
          ></button>
        `;
      })}
    `;
  }

  private renderBuildingLabels(prepared: PreparedPlan): TemplateResult | typeof nothing {
    if (prepared.silhouettes.length === 0) return nothing;
    return html`
      ${prepared.silhouettes.map(
        (sil) => html`
          <span
            class="building-label"
            style="left:${across(sil.labelCenter[0], prepared.bounds)};top:${down(sil.labelCenter[1], prepared.bounds)}"
            aria-hidden="true"
          >
            ${sil.building.name}
          </span>
        `,
      )}
    `;
  }

  private renderRoomLabels(
    prepared: PreparedPlan,
    showClimate: boolean,
    showPresence: boolean,
  ): TemplateResult {
    return html`
      ${prepared.labels.map((placement) =>
        this.renderRoomLabel(placement, prepared.bounds, showClimate, showPresence),
      )}
    `;
  }

  private roomTitle(placement: RoomLabelPlacement): string {
    const fromArea = placement.areaId ? this.areasById.get(placement.areaId)?.name : undefined;
    return fromArea ?? placement.name ?? placement.areaId ?? "";
  }

  private renderRoomLabel(
    placement: RoomLabelPlacement,
    bounds: Box,
    showClimate: boolean,
    showPresence: boolean,
  ): TemplateResult {
    const name = this.roomTitle(placement);
    const live = placement.areaId
      ? roomLiveState(placement.areaId, this.areasById, this.house, this.states)
      : undefined;
    const isCompact = placement.width < 2.6 || placement.height < 2.2;
    const showTemp = showClimate && Boolean(live?.temperature);
    const showTarget = showTemp && Boolean(live?.target) && !isCompact;
    const maxWidth = percent(Math.max(0.08, (placement.width - 0.25) / bounds.width));
    const unit = live?.temperatureUnit ?? this.temperatureUnit;
    return html`
      <div
        class="room-label ${isCompact ? "compact" : ""}"
        style="left:${across(placement.center[0], bounds)};top:${down(placement.center[1], bounds)};--label-max:${maxWidth}"
        aria-hidden="true"
      >
        <span class="room-name">${name}</span>
        ${
          showTemp && live
            ? html`<span class="room-climate"
                >${live.temperature} ${unit}${showTarget ? html`<span class="room-target"> → ${live.target}</span>` : nothing}</span
              >`
            : nothing
        }
      </div>
      ${
        showPresence && !placement.isOutdoors && live
          ? html`<span
              class="presence ${live.isOccupied ? "on" : ""}"
              style="left:${across(placement.presence[0], bounds)};top:${down(placement.presence[1], bounds)}"
              aria-hidden="true"
            >
              <rp-icon .path=${FLOORPLAN_ICONS.presence}></rp-icon>
            </span>`
          : nothing
      }
    `;
  }

  private renderTrackers(
    trackers: readonly TrackerPlacement[],
    bounds: Box,
  ): TemplateResult | typeof nothing {
    if (trackers.length === 0) return nothing;
    return html`
      ${trackers.map(
        ({ tracker, center }) => html`
          <span
            class="tracker-badge"
            title=${tracker.name}
            style="left:${across(center[0], bounds)};top:${down(center[1], bounds)}"
          >
            ${
              tracker.icon
                ? html`<rp-icon .path=${resolveIcon(tracker.icon)}></rp-icon>`
                : trackerInitials(tracker.name)
            }
          </span>
        `,
      )}
    `;
  }

  private renderOpeningInteractions(
    prepared: PreparedPlan,
    showOpenings: boolean,
    alarmEnabled: boolean,
    armed: boolean,
  ): TemplateResult {
    const byId = new Map(prepared.openings.map((geom) => [geom.opening.id, geom]));
    return html`
      ${prepared.openings.map((geom) => this.renderOpeningHit(geom, prepared.bounds))}
      ${
        showOpenings
          ? prepared.iconClusters.map((cluster) =>
              this.renderBadgeCluster(
                cluster,
                byId.get(cluster.openingId),
                prepared.bounds,
                alarmEnabled,
                armed,
              ),
            )
          : nothing
      }
    `;
  }

  private renderOpeningHit(geom: OpeningGeometry, bounds: Box): TemplateResult | typeof nothing {
    const { opening, center, isHorizontal, isInterior, width } = geom;
    if (isInterior && !opening.contact && !opening.second_contact && !opening.shutter)
      return nothing;
    const style = isHorizontal
      ? `left:${across(center[0], bounds)};top:${down(center[1], bounds)};width:${percent((width + 0.3) / bounds.width)};height:${percent(0.7 / bounds.height)}`
      : `left:${across(center[0], bounds)};top:${down(center[1], bounds)};width:${percent(0.7 / bounds.width)};height:${percent((width + 0.3) / bounds.height)}`;
    return html`
      <button
        class="opening-hit"
        style=${style}
        aria-label=${opening.name ?? opening.id}
        data-opening=${opening.id}
        @click=${this.tapOpening}
      ></button>
    `;
  }

  private renderBadgeCluster(
    cluster: IconClusterPlacement,
    geom: OpeningGeometry | undefined,
    bounds: Box,
    alarmEnabled: boolean,
    armed: boolean,
  ): TemplateResult | typeof nothing {
    if (!geom) return nothing;
    const { opening } = geom;
    const open = isOpeningOpen(opening, this.states);
    const closedPct = shutterClosedPercent(opening, this.states);
    const showAlarm = alarmEnabled && Boolean(opening.is_alarmed);
    const statusBadge = showAlarm
      ? this.renderAlarmBadge(armed, open)
      : opening.contact || opening.second_contact
        ? this.renderContactBadge(opening.kind, open)
        : nothing;
    return html`
      <button
        class="badge-cluster ${cluster.isHorizontal ? "" : "vertical"}"
        style="left:${across(cluster.center[0], bounds)};top:${down(cluster.center[1], bounds)}"
        aria-label=${opening.name ?? opening.id}
        data-opening=${opening.id}
        @click=${this.tapOpening}
      >
        ${opening.shutter ? this.renderShutterBadge(closedPct) : nothing}
        ${statusBadge}
      </button>
    `;
  }

  private renderShutterBadge(closedPct: number): TemplateResult {
    const dashOffset = RING_CIRCUMFERENCE * (1 - closedPct / 100);
    const icon = closedPct > 50 ? FLOORPLAN_ICONS.shutterClosed : FLOORPLAN_ICONS.shutterOpen;
    const iconColor = closedPct > 0 ? "#7cc0ea" : "#a8a8a8";
    return html`
      <span class="badge" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="11.5" fill="#232323"></circle>
          <circle cx="12" cy="12" r=${RING_RADIUS} fill="none" stroke="#4a4a4a" stroke-width="2.1"></circle>
          <circle
            cx="12"
            cy="12"
            r=${RING_RADIUS}
            fill="none"
            stroke="#4ba3d8"
            stroke-width="2.1"
            stroke-dasharray=${RING_CIRCUMFERENCE}
            stroke-dashoffset=${dashOffset}
            transform="rotate(-90 12 12)"
          ></circle>
          <path d=${icon} fill=${iconColor} transform="translate(5.5 5.5) scale(0.54)"></path>
        </svg>
      </span>
    `;
  }

  private renderContactBadge(
    kind: OpeningGeometry["opening"]["kind"],
    open: boolean,
  ): TemplateResult {
    const fill = open ? "#3f2d10" : "#232323";
    const color = open ? "#e69a2e" : "#a8a8a8";
    return html`
      <span class="badge" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="11.5" fill=${fill}></circle>
          <path
            d=${contactIconPath(kind, open)}
            fill=${color}
            transform="translate(5 5) scale(0.58)"
          ></path>
        </svg>
      </span>
    `;
  }

  private renderAlarmBadge(armed: boolean, open: boolean): TemplateResult {
    const bad = armed && open;
    const fill = bad ? "#4a1d19" : armed ? "#17361f" : "#232323";
    const color = bad ? "#ff7a6e" : armed ? "#5fc27e" : open ? "#e69a2e" : "#a8a8a8";
    const icon = bad
      ? FLOORPLAN_ICONS.shieldAlert
      : armed
        ? FLOORPLAN_ICONS.shieldArmed
        : FLOORPLAN_ICONS.shieldOff;
    return html`
      <span class="badge" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="11.5" fill=${fill}></circle>
          <path d=${icon} fill=${color} transform="translate(4.8 4.8) scale(0.6)"></path>
        </svg>
      </span>
    `;
  }

  private iconOf(item: PlanItem): IconPath {
    return this.icons[item.entity ?? ""] ?? itemIcon(item, this.house, this.states);
  }

  private renderLightButtons(prepared: PreparedPlan): TemplateResult {
    const { bounds } = prepared;
    return html`
      ${prepared.lights.map(({ item, entity }) =>
        lightBinding(
          entity,
          this.states,
          this.lightReader,
          (live, label) => html`
          <button
            class="light-btn ${live.isOn ? "on" : ""}"
            style="left:${across(item.x, bounds)};top:${down(item.y, bounds)};--light-color:${live.color}"
            aria-label=${label}
            aria-pressed=${live.isOn}
            data-entity=${entity}
            data-item=${item.id}
            @click=${this.tapLight}
          >
            <span class="light-dot">
              <rp-icon .path=${this.iconOf(item)}></rp-icon>
            </span>
          </button>
        `,
        ),
      )}
    `;
  }

  private renderOtherItemButtons(prepared: PreparedPlan, showPresence: boolean): TemplateResult {
    const { bounds } = prepared;
    const visible = prepared.otherItems.filter((item) => {
      if (item.kind === "motion" || item.kind === "presence" || item.kind === "bluetooth") {
        return showPresence;
      }
      return true;
    });
    return html`
      ${visible.map((item) => {
        const active = isItemActive(item, this.states);
        const panel = this.panels.find(({ slug }) => slug === item.panel);
        const label = item.entity ?? panel?.name ?? item.kind;
        return html`
          <button
            class="item-btn ${active ? "active" : ""}"
            style="left:${across(item.x, bounds)};top:${down(item.y, bounds)}"
            aria-label=${label}
            data-item=${item.id}
            data-entity=${item.entity ?? ""}
            @click=${this.tapItem}
          >
            <span class="item-dot">
              <rp-icon .path=${this.iconOf(item)}></rp-icon>
            </span>
          </button>
        `;
      })}
    `;
  }

  private renderSelection(
    prepared: PreparedPlan,
    viewBox: string,
  ): TemplateResult | typeof nothing {
    const { selected } = this;
    if (!selected) return nothing;
    if (selected.kind === "area") {
      const rooms = selected.roomId
        ? prepared.plan.rooms.filter(({ id }) => id === selected.roomId)
        : prepared.plan.rooms.filter(({ area }) => area === selected.id);
      return renderRoomSelection(rooms, viewBox, false);
    }
    if (selected.kind === "group") {
      const group = (this.house.groups ?? []).find(({ id }) => id === selected.id);
      if (!group) return nothing;
      const memberSet = new Set(group.areas);
      return renderRoomSelection(
        prepared.plan.rooms.filter(({ area }) => area !== null && memberSet.has(area)),
        viewBox,
        true,
      );
    }
    if (selected.kind === "opening") {
      const geom = prepared.openings.find(({ opening }) => opening.id === selected.id);
      return geom ? renderOpeningSelection(geom, viewBox) : nothing;
    }
    // All lamps that one switch turns on.
    const items = prepared.plan.items.filter((i) =>
      selected.kind === "light" ? i.entity === selected.entity : i.id === selected.id,
    );
    if (items.length === 0) return nothing;
    return html`
      <svg class="layer selection-layer" viewBox=${viewBox} aria-hidden="true">
        ${items.map(
          ({ x, y }) => svg`
            <circle
              cx=${x}
              cy=${y}
              r="0.45"
              fill="none"
              stroke="var(--rp-accent, #009ac7)"
              stroke-width="2"
              vector-effect="non-scaling-stroke"
            ></circle>
          `,
        )}
      </svg>
    `;
  }

  private tapBackground(event: Event): void {
    if (event.target !== event.currentTarget) return;
    this.dispatchEvent(new CustomEvent("plan-background-tap"));
  }

  private tapRoom(event: Event): void {
    event.stopPropagation();
    const el = event.currentTarget as HTMLElement;
    const areaId = el.dataset["area"] || "";
    const roomId = el.dataset["room"];
    if (!roomId) return;
    this.dispatchEvent(
      new CustomEvent("room-select", { detail: { areaId, roomId }, bubbles: true, composed: true }),
    );
  }

  private tapOpening(event: Event): void {
    event.stopPropagation();
    const openingId = (event.currentTarget as HTMLElement).dataset["opening"];
    if (!openingId) return;
    this.dispatchEvent(
      new CustomEvent("opening-select", { detail: { openingId }, bubbles: true, composed: true }),
    );
  }

  private tapLight(event: Event): void {
    event.stopPropagation();
    const el = event.currentTarget as HTMLElement;
    const entity = el.dataset["entity"];
    const itemId = el.dataset["item"];
    if (!entity) return;
    this.dispatchEvent(
      new CustomEvent("light-toggle", {
        detail: { entity, itemId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private tapItem(event: Event): void {
    event.stopPropagation();
    const itemId = (event.currentTarget as HTMLElement).dataset["item"];
    if (!itemId) return;
    this.dispatchEvent(
      new CustomEvent("item-select", { detail: { itemId }, bubbles: true, composed: true }),
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-floorplan": FloorplanElement;
  }
}

function samePlanView(a: PlanViewTarget | undefined, b: PlanViewTarget | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind || a.planId !== b.planId) return false;
  if (a.kind === "area" && b.kind === "area") return a.areaId === b.areaId;
  if (a.kind === "group" && b.kind === "group") return a.group === b.group;
  if (a.kind === "building" && b.kind === "building") return a.box === b.box;
  return true;
}

function renderRoomSelection(
  rooms: readonly PlanRoom[],
  viewBox: string,
  shaded: boolean,
): TemplateResult | typeof nothing {
  if (rooms.length === 0) return nothing;
  return html`
    <svg class="layer selection-layer" viewBox=${viewBox} aria-hidden="true">
      ${rooms.map(
        (room) => svg`<polygon
          points=${outlinePointsAttr(room.outline)}
          fill=${shaded ? "var(--rp-accent, #009ac7)" : "none"}
          fill-opacity=${shaded ? 0.1 : 0}
          stroke="var(--rp-accent, #009ac7)"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        ></polygon>`,
      )}
    </svg>
  `;
}

function renderOpeningSelection(geom: OpeningGeometry, viewBox: string): TemplateResult {
  const half = geom.width / 2 + 0.14;
  const band = geom.wallThickness + 0.32;
  return html`
    <svg class="layer selection-layer" viewBox=${viewBox} aria-hidden="true">
      <g transform="translate(${geom.center[0]} ${geom.center[1]}) rotate(${geom.angleDeg})">
        <rect
          x=${-half}
          y=${-band / 2}
          width=${half * 2}
          height=${band}
          rx="0.12"
          fill="none"
          stroke="var(--rp-accent, #009ac7)"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        ></rect>
      </g>
    </svg>
  `;
}
