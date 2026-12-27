import { css, html, LitElement, nothing, type PropertyValues, svg, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  type AreaInfo,
  type Box,
  type EntityStates,
  type House,
  type IconClusterPlacement,
  type OpeningGeometry,
  openingIconPlacements,
  type Plan,
  type PlanItem,
  type PlanRoom,
  type PlanViewTarget,
  planOpenings,
  planWalls,
  type RoomLabelPlacement,
  roomAt,
  roomLabelPlacements,
  viewBounds,
  WALL_HALF,
  type WallSegment,
} from "#domain";
import { buttonReset, tokens } from "#ui";
import { contactIconPath, FLOORPLAN_ICONS, lightIconPath } from "./icons";
import { type LightReader, lightBinding } from "./light-binding";
import { across, down, houseGlowOf, type LightGlow, percent, placeBox } from "./place";
import { isAlarmArmed, isOpeningOpen, roomLiveState, shutterClosedPercent } from "./state";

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
  | { readonly kind: "light"; readonly entity: string };

export const ALL_LAYERS: FloorplanLayers = {
  lights: true,
  climate: true,
  openings: true,
  presence: true,
};

interface PreparedLight {
  readonly item: PlanItem;
  readonly isOutdoors: boolean;
  readonly glow: LightGlow;
  readonly icon: string;
}

interface PreparedPlan {
  readonly plan: Plan;
  readonly bounds: Box;
  readonly showOutdoors: boolean;
  readonly outdoorRooms: readonly PlanRoom[];
  readonly indoorRooms: readonly PlanRoom[];
  readonly walls: readonly WallSegment[];
  readonly openings: readonly OpeningGeometry[];
  readonly iconClusters: readonly IconClusterPlacement[];
  readonly labels: readonly RoomLabelPlacement[];
  readonly lights: readonly PreparedLight[];
}

const RING_RADIUS = 10.2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Draws a floor plan from `House`, `AreaInfo[]` and entity states.
 * Computes all geometry once per plan/view so live state changes only update opacity,
 * colors, and transforms without measuring layout.
 */
@customElement("rp-floorplan")
export class FloorplanElement extends LitElement {
  static override styles = [
    tokens,
    buttonReset,
    css`
      :host {
        display: block;
      }
      .frame {
        position: relative;
        overflow: hidden;
        border: 1px solid #2b2b2b;
        border-radius: 12px;
        background: #111111;
        color: #e1e1e1;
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
      .outdoor-base {
        fill: #171a17;
        stroke: #262a26;
        stroke-width: 0.06;
      }
      .outdoor-zone {
        fill: #20211f;
      }
      .wall-line {
        stroke: #3d3d3d;
        stroke-linecap: square;
      }
      .room-fill {
        fill: #1c1c1c;
      }
      .opening-gap {
        fill: #1c1c1c;
      }
      .sash {
        transition: opacity 180ms ease-in-out;
      }
      .sash-leaf {
        stroke-width: 0.12;
        stroke-linecap: round;
        fill: none;
      }
      .sash-arc {
        stroke-width: 0.05;
        stroke-opacity: 0.45;
        fill: none;
      }
      .room-hit {
        position: absolute;
        z-index: 4;
        border-radius: 4px;
      }
      .room-hit:focus-visible {
        outline: 2px solid #009ac7;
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
        color: #e1e1e1;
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
        color: #9b9b9b;
        font-size: 11.5px;
        font-weight: 400;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .room-label.compact .room-climate {
        font-size: 10px;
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
      .opening-hit {
        position: absolute;
        z-index: 5;
        min-width: 40px;
        min-height: 40px;
        transform: translate(-50%, -50%);
        border-radius: 8px;
      }
      .opening-hit:focus-visible {
        outline: 2px solid #009ac7;
        outline-offset: 0;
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
      .light-btn {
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
        border-radius: 50%;
        background: #2c2c2c;
        color: #9b9b9b;
        transition: transform 180ms ease-in-out;
        --rp-icon-size: 18px;
      }
      .light-btn.small .light-dot {
        width: 22px;
        height: 22px;
        --rp-icon-size: 13px;
      }
      .light-btn.on .light-dot {
        background: #3a3020;
        color: var(--light-color);
      }
      .light-btn:active .light-dot {
        transform: scale(1.15);
      }
      .selection-layer {
        z-index: 7;
        pointer-events: none;
      }
      .overlay-slot {
        position: absolute;
        inset: 0;
        z-index: 8;
        pointer-events: none;
      }
      .empty {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 200px;
        color: #9b9b9b;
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
  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  @property({ attribute: false }) view!: PlanViewTarget;
  @property({ attribute: false }) layers: FloorplanLayers = ALL_LAYERS;
  @property({ attribute: false }) selected?: FloorplanSelection | undefined;
  @property({ attribute: false }) mode: "live" | "edit" = "live";
  @property({ type: String }) temperatureUnit = "°C";

  private prepared?: PreparedPlan;
  private preparedKey?: {
    readonly house: House;
    readonly view: PlanViewTarget;
  };
  private areasById: ReadonlyMap<string, AreaInfo> = new Map();

  /** Exposes the current viewBox bounds for edit overlays without measuring layout. */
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

  private prepare(): PreparedPlan | undefined {
    const { house, view } = this;
    if (!house || !view) return undefined;
    const plan = house.plans.find(({ id }) => id === view.planId);
    if (!plan) return undefined;

    const bounds = viewBounds(plan, view);
    const showOutdoors = view.kind === "outdoors";
    const outdoorRooms = [...plan.rooms.filter(({ is_outdoors }) => is_outdoors)].sort(
      (a, b) => b.width * b.height - a.width * a.height,
    );
    const indoorRooms = plan.rooms.filter(({ is_outdoors }) => !is_outdoors);
    const walls = planWalls(plan, []);
    const openings = planOpenings(plan, house.openings);
    const alarmEnabled = house.plugins.includes("alarm");
    const iconClusters = openingIconPlacements(plan, house.openings, { alarmEnabled });
    const labels = roomLabelPlacements(plan, showOutdoors, iconClusters);

    const lightMeta = new Map<string, string | undefined>();
    for (const settings of Object.values(house.areas)) {
      for (const light of settings?.lights ?? []) {
        lightMeta.set(light.entity, light.icon);
      }
    }

    const lights: PreparedLight[] = plan.items.map((item) => {
      const host = roomAt(plan, [item.x, item.y]);
      return {
        item,
        isOutdoors: host ? host.is_outdoors : false,
        glow: houseGlowOf(item, plan, house.openings, bounds),
        icon: lightIconPath(lightMeta.get(item.entity), item.entity, item.shape),
      };
    });

    return {
      plan,
      bounds,
      showOutdoors,
      outdoorRooms,
      indoorRooms,
      walls,
      openings,
      iconClusters,
      labels,
      lights,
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

    return html`
      <div class="frame" @click=${this.tapBackground}>
        <div class="ratio" style="--ratio:${percent(bounds.height / bounds.width)}"></div>

        ${this.renderOutdoorLayer(prepared, viewBox)}
        ${showLights ? this.renderGlows(prepared.lights.filter((l) => l.isOutdoors)) : nothing}
        ${this.renderIndoorLayer(prepared, viewBox)}
        ${showLights ? this.renderGlows(prepared.lights.filter((l) => !l.isOutdoors)) : nothing}
        ${this.renderOpeningsSvg(prepared, viewBox, showOpenings, alarmEnabled, armed)}

        ${this.renderRoomButtons(prepared)}
        ${this.renderRoomLabels(prepared, showClimate, showPresence)}
        ${this.renderOpeningInteractions(prepared, showOpenings, alarmEnabled, armed)}
        ${showLights ? this.renderLightButtons(prepared) : nothing}
        ${this.renderSelection(prepared, viewBox)}

        <div class="overlay-slot"><slot name="overlay"></slot></div>
      </div>
    `;
  }

  private renderOutdoorLayer(
    prepared: PreparedPlan,
    viewBox: string,
  ): TemplateResult | typeof nothing {
    if (prepared.outdoorRooms.length === 0) return nothing;
    const largest = prepared.outdoorRooms[0];
    return html`
      <svg class="layer svg-layer" viewBox=${viewBox} aria-hidden="true">
        ${prepared.outdoorRooms.map((room) => {
          const isBase = room === largest && prepared.outdoorRooms.length > 1;
          return svg`<rect
            class=${isBase ? "outdoor-base" : "outdoor-zone"}
            x=${room.x}
            y=${room.y}
            width=${room.width}
            height=${room.height}
            rx="0.5"
          ></rect>`;
        })}
      </svg>
    `;
  }

  private renderIndoorLayer(prepared: PreparedPlan, viewBox: string): TemplateResult {
    const strokeWidth = WALL_HALF * 2;
    return html`
      <svg class="layer svg-layer" viewBox=${viewBox} aria-hidden="true">
        ${prepared.indoorRooms.map(
          (room) => svg`<rect
            class="room-fill"
            x=${room.x}
            y=${room.y}
            width=${room.width}
            height=${room.height}
          ></rect>`,
        )}
        ${prepared.walls.map(
          ([[x1, y1], [x2, y2]]) => svg`<line
            class="wall-line"
            x1=${x1}
            y1=${y1}
            x2=${x2}
            y2=${y2}
            stroke-width=${strokeWidth}
          ></line>`,
        )}
      </svg>
    `;
  }

  private renderGlows(lights: readonly PreparedLight[]): TemplateResult {
    return html`
      <div class="layer glow-layer" aria-hidden="true">
        ${lights.map(({ item, glow }) => {
          const isPreview =
            this.mode === "edit" &&
            this.selected?.kind === "light" &&
            this.selected.entity === item.entity;
          return lightBinding(item.entity, this.states, this.lightReader, (live) => {
            const opacity = live.isOn ? live.opacity : isPreview ? 0.45 : 0;
            return html`
            <div class="glow" style="opacity:${opacity}">
              <div style=${glow.reach}>
                <div class="glow-color" style="${glow.sides};--glow-color:${live.color}"></div>
              </div>
            </div>
          `;
          });
        })}
      </div>
    `;
  }

  private renderOpeningsSvg(
    prepared: PreparedPlan,
    viewBox: string,
    showOpenings: boolean,
    alarmEnabled: boolean,
    armed: boolean,
  ): TemplateResult {
    return html`
      <svg class="layer svg-layer" viewBox=${viewBox} aria-hidden="true">
        ${prepared.openings.map((geom) =>
          this.renderOpeningGraphic(geom, showOpenings, alarmEnabled, armed),
        )}
      </svg>
    `;
  }

  private renderOpeningGraphic(
    geom: OpeningGeometry,
    showOpenings: boolean,
    alarmEnabled: boolean,
    armed: boolean,
  ) {
    const { opening, isHorizontal, center, isInterior, sash, width } = geom;
    const open = isOpeningOpen(opening, this.states);
    const isAlarmed = showOpenings && alarmEnabled && Boolean(opening.is_alarmed);
    const lineColor = openingLineColor(opening, open, showOpenings, isAlarmed, armed, isInterior);
    const sashColor = openingSashColor(opening, isInterior, isAlarmed && armed && open);
    const showSash =
      sash !== null &&
      ((isInterior && !opening.contact && opening.kind === "door") || (open && showOpenings));

    return svg`
      ${wallBar(center, width, WALL_HALF * 2 + 0.04, isHorizontal, "#1c1c1c")}
      ${renderOpeningBody(opening, center, width, isHorizontal, lineColor, open && showOpenings, showSash)}
      ${renderDoubleMullion(opening, center, isHorizontal, lineColor)}
      ${
        sash
          ? svg`<g class="sash" opacity=${showSash ? 1 : 0}>
              <path
                class="sash-leaf"
                stroke=${sashColor}
                d="M${sash.openTip[0]} ${sash.openTip[1]}L${sash.hinge[0]} ${sash.hinge[1]}"
              ></path>
              <path
                class="sash-arc"
                stroke=${sashColor}
                d="M${sash.openTip[0]} ${sash.openTip[1]}A${sash.length} ${sash.length} 0 0 ${sash.sweep} ${sash.closedTip[0]} ${sash.closedTip[1]}"
              ></path>
            </g>`
          : nothing
      }
    `;
  }

  private renderRoomButtons(prepared: PreparedPlan): TemplateResult {
    const rooms = prepared.showOutdoors
      ? [...prepared.outdoorRooms, ...prepared.indoorRooms]
      : prepared.indoorRooms;
    return html`
      ${rooms.map((room) => {
        const area = this.areasById.get(room.area);
        const label = area?.name ?? room.area;
        return html`
          <button
            class="room-hit"
            style=${placeBox(room, prepared.bounds)}
            aria-label=${label}
            data-area=${room.area}
            data-room=${room.id}
            @click=${this.tapRoom}
          ></button>
        `;
      })}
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

  private renderRoomLabel(
    placement: RoomLabelPlacement,
    bounds: Box,
    showClimate: boolean,
    showPresence: boolean,
  ): TemplateResult {
    const name = this.areasById.get(placement.areaId)?.name ?? placement.areaId;
    const live = roomLiveState(placement.areaId, this.areasById, this.house, this.states);
    const isCompact = placement.width < 5.5 || placement.height < 4.8;
    const showTemp = showClimate && Boolean(live.temperature);
    const showTarget = showTemp && Boolean(live.target) && !isCompact;
    const maxWidth = percent(Math.max(0.08, (placement.width - 0.6) / bounds.width));
    const unit = live.temperatureUnit ?? this.temperatureUnit;
    return html`
      <div
        class="room-label ${isCompact ? "compact" : ""}"
        style="left:${across(placement.center[0], bounds)};top:${down(placement.center[1], bounds)};--label-max:${maxWidth}"
        aria-hidden="true"
      >
        <span class="room-name">${name}</span>
        ${
          showTemp
            ? html`<span class="room-climate"
                >${live.temperature} ${unit}${showTarget ? html`<span class="room-target"> → ${live.target}</span>` : nothing}</span
              >`
            : nothing
        }
      </div>
      ${
        showPresence && !placement.isOutdoors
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
    if (isInterior && this.mode !== "edit" && !opening.contact && !opening.shutter) return nothing;
    const style = isHorizontal
      ? `left:${across(center[0], bounds)};top:${down(center[1], bounds)};width:${percent((width + 0.6) / bounds.width)};height:${percent(1.4 / bounds.height)}`
      : `left:${across(center[0], bounds)};top:${down(center[1], bounds)};width:${percent(1.4 / bounds.width)};height:${percent((width + 0.6) / bounds.height)}`;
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
      : opening.contact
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

  private renderLightButtons(prepared: PreparedPlan): TemplateResult {
    const { bounds } = prepared;
    return html`
      ${prepared.lights.map(({ item, isOutdoors, icon }) => {
        const isSmall = prepared.showOutdoors && !isOutdoors;
        return lightBinding(item.entity, this.states, this.lightReader, (live, label) => {
          return html`
          <button
            class="light-btn ${live.isOn ? "on" : ""} ${isSmall ? "small" : ""}"
            style="left:${across(item.x, bounds)};top:${down(item.y, bounds)};--light-color:${live.color}"
            aria-label=${label}
            aria-pressed=${live.isOn}
            data-entity=${item.entity}
            @click=${this.tapLight}
          >
            <span class="light-dot">
              <rp-icon .path=${icon}></rp-icon>
            </span>
          </button>
        `;
        });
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
      const group = this.house.groups.find(({ id }) => id === selected.id);
      if (!group) return nothing;
      const memberSet = new Set(group.areas);
      return renderRoomSelection(
        prepared.plan.rooms.filter(({ area }) => memberSet.has(area)),
        viewBox,
        true,
      );
    }
    if (selected.kind === "opening") {
      const geom = prepared.openings.find(({ opening }) => opening.id === selected.id);
      return geom ? renderOpeningSelection(geom, viewBox) : nothing;
    }
    const light = prepared.lights.find(({ item }) => item.entity === selected.entity);
    if (!light) return nothing;
    return html`
      <svg class="layer selection-layer" viewBox=${viewBox} aria-hidden="true">
        <circle
          cx=${light.item.x}
          cy=${light.item.y}
          r="0.95"
          fill="none"
          stroke="#009ac7"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        ></circle>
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
    const areaId = el.dataset["area"];
    const roomId = el.dataset["room"];
    if (!areaId || !roomId) return;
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
    const entity = (event.currentTarget as HTMLElement).dataset["entity"];
    if (!entity) return;
    const type = this.mode === "edit" ? "light-select" : "light-toggle";
    this.dispatchEvent(
      new CustomEvent(type, { detail: { entity }, bubbles: true, composed: true }),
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
  return true;
}

function openingLineColor(
  opening: OpeningGeometry["opening"],
  open: boolean,
  showOpenings: boolean,
  isAlarmed: boolean,
  armed: boolean,
  isInterior: boolean,
): string {
  if (isAlarmed && armed) return open ? "#e0564a" : "#5fc27e";
  if (opening.kind === "window" || (opening.kind === "door" && opening.shutter)) return "#7fa9bd";
  if (opening.kind === "garage") return open && showOpenings ? "#e69a2e" : "#8a8a8a";
  return showOpenings && !isInterior ? "#8a8a8a" : "#666666";
}

function openingSashColor(
  opening: OpeningGeometry["opening"],
  isInterior: boolean,
  isArmedAlert: boolean,
): string {
  if (isInterior && !opening.contact) return "#5c5c5c";
  return isArmedAlert ? "#e0564a" : "#e69a2e";
}

function wallBar(
  center: readonly [number, number],
  width: number,
  thickness: number,
  isHorizontal: boolean,
  fill: string,
) {
  const half = width / 2;
  return isHorizontal
    ? svg`<rect x=${center[0] - half} y=${center[1] - thickness / 2} width=${width} height=${thickness} fill=${fill}></rect>`
    : svg`<rect x=${center[0] - thickness / 2} y=${center[1] - half} width=${thickness} height=${width} fill=${fill}></rect>`;
}

function renderGarageBar(
  center: readonly [number, number],
  width: number,
  isHorizontal: boolean,
  lineColor: string,
  showOpen: boolean,
) {
  const half = width / 2;
  const x = isHorizontal ? center[0] - half : center[0] - 0.1;
  const y = isHorizontal ? center[1] - 0.1 : center[1] - half;
  const w = isHorizontal ? width : 0.2;
  const h = isHorizontal ? 0.2 : width;
  return svg`<rect x=${x} y=${y} width=${w} height=${h} fill=${lineColor} opacity=${showOpen ? 0.6 : 1} stroke-dasharray=${showOpen ? "0.3" : ""}></rect>`;
}

function renderOpeningBody(
  opening: OpeningGeometry["opening"],
  center: readonly [number, number],
  width: number,
  isHorizontal: boolean,
  lineColor: string,
  showOpen: boolean,
  showSash: boolean,
) {
  if (opening.kind === "passage") return nothing;
  if (opening.kind === "garage") {
    return renderGarageBar(center, width, isHorizontal, lineColor, showOpen);
  }
  if (opening.kind === "window" || opening.shutter) {
    return wallBar(center, width, 0.1, isHorizontal, lineColor);
  }
  return showSash ? nothing : wallBar(center, width, 0.16, isHorizontal, lineColor);
}

function renderDoubleMullion(
  opening: OpeningGeometry["opening"],
  center: readonly [number, number],
  isHorizontal: boolean,
  lineColor: string,
) {
  if (!opening.is_double || opening.kind === "garage" || opening.kind === "passage") return nothing;
  return isHorizontal
    ? svg`<rect x=${center[0] - 0.05} y=${center[1] - WALL_HALF} width="0.1" height=${WALL_HALF * 2} fill=${lineColor}></rect>`
    : svg`<rect x=${center[0] - WALL_HALF} y=${center[1] - 0.05} width=${WALL_HALF * 2} height="0.1" fill=${lineColor}></rect>`;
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
        (room) => svg`<rect
          x=${room.x}
          y=${room.y}
          width=${room.width}
          height=${room.height}
          rx="0.25"
          fill=${shaded ? "#009ac7" : "none"}
          fill-opacity=${shaded ? 0.1 : 0}
          stroke="#009ac7"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        ></rect>`,
      )}
    </svg>
  `;
}

function renderOpeningSelection(geom: OpeningGeometry, viewBox: string): TemplateResult {
  const half = geom.width / 2 + 0.25;
  const [cx, cy] = geom.center;
  const x = geom.isHorizontal ? cx - half : cx - 0.7;
  const y = geom.isHorizontal ? cy - 0.7 : cy - half;
  const width = geom.isHorizontal ? half * 2 : 1.4;
  const height = geom.isHorizontal ? 1.4 : half * 2;
  return html`
    <svg class="layer selection-layer" viewBox=${viewBox} aria-hidden="true">
      <rect
        x=${x}
        y=${y}
        width=${width}
        height=${height}
        rx="0.3"
        fill="none"
        stroke="#009ac7"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
      ></rect>
    </svg>
  `;
}
