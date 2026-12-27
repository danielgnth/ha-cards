import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { isOpeningOpen, lightLiveState, shutterClosedPercent } from "#features/floorplan";
import type {
  AreaInfo,
  EntityStates,
  House,
  Opening,
  Plan,
  PlanPoint,
  Surroundings,
} from "#shared/domain";
import {
  buildingRoofs,
  footprintOf,
  type Ground,
  groundOf,
  LEVEL,
  lightReachOutline,
  onLot,
  spotOfPart,
} from "#shared/house";
import { buttonReset, tokens } from "#shared/ui";
import { type Badge, badgesOf } from "./badges";
import {
  aboveGround,
  type Bounds,
  between,
  moved,
  type Pose,
  poseOf,
  rayThrough,
  turned,
  viewOf,
  zoomed,
} from "./camera";
import { drawLightMap, type Lit, type MapArea } from "./light-map";
import { type Batch, type Layer, Renderer, type Shot, type Terrain } from "./renderer";
import { type RoofTouch, touchRoof } from "./roof-touch";
import type { PlacedPart } from "./roofs";
import {
  buildCeiling,
  buildOpenings,
  buildPlan,
  contains,
  elevationOf,
  isOutdoors,
  lowestAlong,
  type Meshes,
  type Stand,
} from "./scene";
import { type SunPlace, skyOf, sunNow, sunOf } from "./sun";
import {
  type Backdrop,
  buildNeighbours,
  buildTerrain,
  cutsOf,
  drawGround,
  HORIZON,
} from "./terrain";
import { project, type Vec3 } from "./vector";

const INNER_WALLS = 1.15;
const FRONT_WALLS = 0.22;
const MOVE_TIME = 360;
const TAP_DISTANCE = 6;

/** One plan on the graphics card. */
interface Stage {
  readonly plan: Plan;
  readonly fixed: readonly [solid: Batch, clear: Batch];
  readonly shade?: Batch | undefined;
  readonly footprint: readonly (readonly PlanPoint[])[];
  moving?: { readonly key: string; readonly batches: readonly [solid: Batch, clear: Batch] };
  lights?: { readonly key: string; readonly texture: WebGLTexture };
  readonly canvas: HTMLCanvasElement;
  readonly area: MapArea;
}

type Roofs = ReturnType<typeof buildingRoofs>;

/** What needs everything to be built again. */
const BUILT = ["house", "planId", "chosenPart", "backdrop", "surroundings"] as const;

/** From one floor to another. */
interface Trip {
  readonly from: Pose;
  readonly to: Pose;
  readonly begin: number;
}

/**
 * The house in three dimensions: all of it, or one floor that one looks into. Turned with one
 * finger, moved with two. Fires the same events as `rp-floorplan`.
 */
@customElement("rp-house-3d")
export class House3d extends LitElement {
  static override styles = [
    tokens,
    buttonReset,
    css`
      :host {
        display: block;
      }
      .stage {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
        border-radius: 12px;
        background: var(--primary-background-color, #111);
        color: #e1e1e1;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
        cursor: grab;
      }
      .stage:active {
        cursor: grabbing;
      }
      canvas {
        display: block;
        width: 100%;
        height: 100%;
      }
      .badge {
        position: absolute;
        top: 0;
        left: 0;
      }
      .label {
        pointer-events: none;
        text-align: center;
        line-height: 1.25;
        white-space: nowrap;
        font-size: 13px;
        font-weight: 500;
        padding: 2px 8px;
        border-radius: 8px;
        background: rgba(17, 17, 17, 0.55);
      }
      .label small {
        display: block;
        color: #c9c9c9;
        font-size: 11.5px;
        font-weight: 400;
      }
      button.badge {
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 40px;
        min-height: 40px;
        border-radius: 50%;
      }
      .dot {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 26px;
        border-radius: 50%;
        background: rgba(34, 34, 34, 0.82);
        color: #a8a8a8;
        --rp-icon-size: 16px;
      }
      .on .dot {
        background: rgba(58, 48, 32, 0.9);
        color: var(--badge-color, #e1e1e1);
      }
      .person .dot {
        width: 30px;
        height: 30px;
        background: #009ac7;
        color: #fff;
        font-size: 12px;
        font-weight: 600;
      }
      button.badge:focus-visible {
        outline: 2px solid #009ac7;
      }
      .sorry {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 200px;
        color: #9b9b9b;
        font-size: 14px;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  /** The floor one looks into. Nothing, or the plan of outdoors, for everything with its roofs. */
  @property({ attribute: false }) planId: string | null = null;
  /** Whether inner walls keep their height while one looks into a floor. */
  @property({ attribute: false }) hasHighWalls = false;
  /** The building whose roof reacts to touches, with `roof-press`, `roof-drag` and `roof-drop`. */
  @property({ attribute: false }) roofId?: string | undefined;
  @property({ attribute: false }) chosenPart?: string | undefined;
  /** What is around the house, as long as one does not look into a floor. */
  @property({ attribute: false }) backdrop: Backdrop = "studio";
  @property({ attribute: false }) surroundings?: Surroundings | null | undefined;
  /** Another time than now. */
  @property({ attribute: false }) sun?: SunPlace | undefined;
  @property({ attribute: false }) temperatureUnit = "°C";
  @property({ attribute: false }) unavailableText = "";
  @state() private hasFailed = false;
  @query("canvas") private canvas?: HTMLCanvasElement;

  private renderer?: Renderer | undefined;
  private stages: Stage[] = [];
  private ground: Ground = LEVEL;
  private terrain?: Terrain | undefined;
  private bounds: Bounds = { center: [0, 0, 0], half: [1, 1, 1], radius: 10 };
  private pose?: Pose;
  private trip?: Trip | undefined;
  private frame = 0;
  private life = 0;
  private badges: readonly Badge[] = [];
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private travelled = 0;
  /** The finger that pulls something on the roof. */
  private puller?: number | undefined;
  private readonly sizes = new ResizeObserver(() => this.redraw());

  override connectedCallback(): void {
    super.connectedCallback();
    this.sizes.observe(this);
    // The graphics card forgot everything when it was removed.
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.sizes.disconnect();
    cancelAnimationFrame(this.frame);
    if (this.renderer) this.clear(this.renderer);
    this.renderer?.dispose();
    this.renderer = undefined;
    this.stages = [];
    // A canvas never gets its context back.
    this.life++;
  }

  private get opened(): Plan | undefined {
    const plan = this.house.plans.find(({ id }) => id === this.planId);
    return plan && !isOutdoors(plan) ? plan : undefined;
  }

  /** On a floor, its walls are straight. From outside, a building stands as it does on the plot. */
  private get shown(): House {
    return this.opened ? this.house : onLot(this.house);
  }

  private get hasHorizon(): boolean {
    return this.backdrop !== "studio" && !this.opened;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const isMoved = changed.has("house") || changed.has("surroundings");
    if (isMoved) this.ground = groundOf(this.house, this.surroundings);
    if (isMoved || changed.has("states") || changed.has("planId")) {
      this.badges = this.roofId
        ? []
        : badgesOf(
            this.shown,
            this.areas,
            this.states,
            this.opened,
            this.temperatureUnit,
            this.ground,
          );
    }
  }

  protected override render(): TemplateResult {
    if (this.hasFailed) return html`<div class="sorry">${this.unavailableText}</div>`;
    return html`
      <div
        class="stage"
        @pointerdown=${this.press}
        @pointermove=${this.drag}
        @pointerup=${this.release}
        @pointercancel=${this.release}
        @wheel=${this.wheel}
        @contextmenu=${this.prevent}
      >
        ${keyed(this.life, html`<canvas aria-hidden="true"></canvas>`)}
        ${this.badges.map(renderBadge)}
      </div>
    `;
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (this.hasFailed || !this.isConnected || !this.canvas) return;
    const isNew = !this.renderer;
    try {
      this.renderer ??= new Renderer(this.canvas);
    } catch {
      this.hasFailed = true;
      return;
    }
    if (isNew || BUILT.some((name) => changed.has(name))) this.build(this.renderer, changed);
    this.follow(this.renderer);
    this.redraw();
  }

  private clear(renderer: Renderer): void {
    for (const { fixed, moving, lights, shade } of this.stages) {
      const batches = [...fixed, ...(moving?.batches ?? []), ...(shade ? [shade] : [])];
      for (const batch of batches) renderer.free(batch);
      if (lights) renderer.freeTexture(lights.texture);
    }
    if (this.terrain) {
      renderer.free(this.terrain.batch);
      renderer.freeTexture(this.terrain.paint);
      if (this.terrain.neighbours) renderer.free(this.terrain.neighbours);
      this.terrain = undefined;
    }
  }

  private build(renderer: Renderer, changed: PropertyValues<this>): void {
    this.clear(renderer);
    const { shown: house, opened } = this;
    const roofs = opened ? undefined : buildingRoofs(this.house, true);
    const { ground } = this;
    // Cellars may look out of the ground if it is not level.
    const plans = opened
      ? [opened]
      : house.plans.filter((plan) => isOutdoors(plan) || plan.level >= 0 || !ground.isLevel);
    const onRoofs = roofs ? this.partsOn(house, roofs) : [];
    const footprints = new Map(plans.map((plan) => [plan.id, footprintOf(plan)]));
    const hasTerrain = !opened && (this.hasHorizon || !ground.isLevel);
    this.stages = plans.map((plan) => {
      const footprint = footprints.get(plan.id) ?? [];
      const stand = { ground, hasTerrain, foot: opened ? 0 : this.footOf(plan, plans, footprint) };
      const built = buildPlan(
        plan,
        house.openings,
        footprint,
        roofs && (roofs.get(plan.id) ?? []),
        onRoofs.filter(({ spot }) => spot.planId === plan.id),
        stand satisfies Stand,
      );
      return {
        plan,
        footprint,
        fixed: upload(renderer, built),
        shade: opened ? renderer.batch(buildCeiling(plan, footprint)) : undefined,
        canvas: document.createElement("canvas"),
        area: areaOf(plan),
      };
    });
    this.bounds = boundsOf(house, plans, opened !== undefined);
    if (hasTerrain) this.buildAround(renderer, house, plans, footprints);
    const ratio = this.clientWidth / (this.clientHeight || 1) || 1;
    const pose = poseOf(this.bounds, opened ? 0.95 : 0.5, ratio);
    if (!this.pose || changed.has("planId")) this.travel(pose);
  }

  /** How far the walls of the lowest floor have to go on, so that no building floats. */
  private footOf(
    plan: Plan,
    plans: readonly Plan[],
    footprint: readonly (readonly PlanPoint[])[],
  ): number {
    const isLowest = !plans.some((p) => p.building === plan.building && p.level < plan.level);
    if (isOutdoors(plan) || !isLowest || this.ground.isLevel) return 0;
    const lowest = Math.min(...footprint.map((outline) => lowestAlong(outline, this.ground)));
    return Number.isFinite(lowest) ? Math.max(0, elevationOf(this.house, plan) - lowest + 0.3) : 0;
  }

  private buildAround(
    renderer: Renderer,
    house: House,
    plans: readonly Plan[],
    footprints: ReadonlyMap<string, readonly (readonly PlanPoint[])[]>,
  ): void {
    const { ground, hasHorizon, bounds, surroundings, backdrop } = this;
    const [x, , y] = bounds.center;
    const [halfX, , halfY] = bounds.half;
    const area = {
      x: x - halfX - 1,
      y: y - halfY - 1,
      width: 2 * halfX + 2,
      height: 2 * halfY + 2,
    };
    const cuts = cutsOf(house, footprints, (plan) => elevationOf(this.house, plan));
    const canvas = document.createElement("canvas");
    drawGround(canvas, plans.find(isOutdoors), area);
    this.terrain = {
      batch: renderer.batch(buildTerrain(ground, area, cuts, hasHorizon)),
      neighbours:
        surroundings && hasHorizon
          ? renderer.batch(buildNeighbours(surroundings, house.north))
          : undefined,
      paint: renderer.texture(canvas),
      area,
      fade: backdrop === "ground" ? [bounds.radius * 1.5, bounds.radius * 9] : [1e8, 2e8],
    };
  }

  private partsOn(house: House, roofs: Roofs): PlacedPart[] {
    return house.buildings.flatMap((building) => {
      const plans = house.plans.filter((plan) => plan.building === building.id);
      return (building.roof?.parts ?? []).flatMap((part) => {
        const spot = spotOfPart(part, roofs, plans);
        return spot ? [{ part, spot, isChosen: part.id === this.chosenPart }] : [];
      });
    });
  }

  /** Brings doors, shutters and light up to date, as far as they have changed. */
  private follow(renderer: Renderer): void {
    const { shown: house, states } = this;
    for (const stage of this.stages) {
      const { plan } = stage;
      const openings = house.openings.filter(({ place }) => place?.plan === plan.id);
      const now = new Map(openings.map((opening) => [opening.id, this.stateOf(opening)]));
      const key = JSON.stringify([...now]);
      if (stage.moving?.key !== key) {
        for (const batch of stage.moving?.batches ?? []) renderer.free(batch);
        const built = buildOpenings(
          plan,
          openings,
          stage.footprint,
          (opening) => this.stateOf(opening),
          this.ground,
        );
        stage.moving = { key, batches: upload(renderer, built) };
      }
      const lights = plan.items.flatMap((item) => {
        if (item.kind !== "light" || !item.entity) return [];
        const { isOn, color, opacity } = lightLiveState(item.entity, states);
        return isOn ? [{ item, color, strength: opacity }] : [];
      });
      const lightKey = JSON.stringify(lights);
      if (stage.lights?.key !== lightKey) {
        const walls = this.wallsOf(plan);
        const lit = lights.map(
          (light): Lit => ({
            ...light,
            outline: lightReachOutline(light.item, light.item.reach ?? 3.5, walls),
          }),
        );
        drawLightMap(stage.canvas, stage.area, lit);
        const texture = renderer.texture(stage.canvas, stage.lights?.texture);
        stage.lights = { key: lightKey, texture };
      }
    }
  }

  /** What stops light on a plan. Outdoors, those are the houses as well. */
  private wallsOf(plan: Plan): (readonly [PlanPoint, PlanPoint])[] {
    const plans = isOutdoors(plan)
      ? [plan, ...this.shown.plans.filter(({ building, level }) => building && level === 0)]
      : [plan];
    return plans.flatMap(({ walls }) =>
      walls
        .filter(({ kind }) => kind === "outer" || kind === "inner")
        .map(({ begin, end }) => [begin, end] as const),
    );
  }

  private stateOf(opening: Opening): { isOpen: boolean; closed: number } {
    const isOpen = isOpeningOpen(opening, this.states);
    if (opening.shutter)
      return { isOpen, closed: shutterClosedPercent(opening, this.states) / 100 };
    return { isOpen, closed: isOpen ? 0 : 1 };
  }

  private travel(to: Pose): void {
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.trip =
      this.pose && !isCalm ? { from: this.pose, to, begin: performance.now() } : undefined;
    if (!this.trip) this.pose = to;
  }

  /** One step of the way to another floor. */
  private proceed({ from, to, begin }: Trip): void {
    const share = Math.min(1, (performance.now() - begin) / MOVE_TIME);
    this.pose = between(from, to, 1 - (1 - share) ** 3);
    if (share < 1) this.redraw();
    else this.trip = undefined;
  }

  private redraw(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  private draw(): void {
    if (this.trip) this.proceed(this.trip);
    const { canvas, renderer, pose, bounds, opened } = this;
    const { clientWidth: width, clientHeight: height } = this;
    if (!canvas || !renderer || !pose || width === 0 || height === 0) return;
    const density = Math.min(2, devicePixelRatio);
    const wide = Math.round(width * density);
    const high = Math.round(height * density);
    if (canvas.width !== wide || canvas.height !== high) {
      canvas.width = wide;
      canvas.height = high;
    }
    const { hasHorizon } = this;
    const view = viewOf(
      hasHorizon ? aboveGround(pose, bounds, width / height, this.ground.at) : pose,
      bounds,
      width / height,
      hasHorizon ? HORIZON : 0,
    );
    const { matrix, eye } = view;
    const layers = this.stages.flatMap((stage): Layer[] => {
      const { plan, fixed, moving, lights, area, shade } = stage;
      if (!moving || !lights) return [];
      return [
        {
          elevation: opened ? 0 : elevationOf(this.house, plan),
          solid: [fixed[0], moving.batches[0]],
          clear: [fixed[1], moving.batches[1]],
          shade,
          lights: lights.texture,
          area,
        },
      ];
    });
    const garden = layers.find((_, i) => this.stages[i]?.plan.building === null);
    const turnedBy = this.house.buildings.find(({ id }) => id === opened?.building)?.angle ?? 0;
    const state = this.states.get("sun.sun");
    const sun = sunOf(
      this.sun ?? sunNow(state),
      this.house.north - turnedBy,
      state?.state === "below_horizon",
    );
    const inner = this.hasHighWalls && opened ? opened.height : INNER_WALLS;
    const shot: Shot = {
      view: matrix,
      eye,
      from: view.from,
      opening: [...view.forward, view.distance - bounds.radius * 0.85],
      heights: opened ? [opened.height, inner, FRONT_WALLS] : [0, 0, 0],
      sun: sun.direction,
      day: sun.day,
      high: sun.high,
      center: bounds.center,
      radius: bounds.radius * 1.1,
      sky:
        hasHorizon && this.backdrop === "sky"
          ? { look: view.look, seen: sun.seen, ...skyOf(sun) }
          : undefined,
    };
    renderer.draw(layers, garden, shot, this.terrain);
    const elements = this.renderRoot.querySelectorAll<HTMLElement>(".badge");
    this.badges.forEach((badge, i) => {
      const element = elements[i];
      const place = project(matrix, badge.at);
      if (!element) return;
      element.style.visibility = place ? "visible" : "hidden";
      if (!place) return;
      const x = ((place[0] + 1) / 2) * width;
      const y = ((1 - place[1]) / 2) * height;
      element.style.opacity = opened || this.isSeen(badge.at, eye, pose.pitch) ? "1" : "0.25";
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    });
  }

  /** Whether no building stands between a point outdoors and whoever looks at it. */
  private isSeen([x, y, z]: Vec3, [eyeX, eyeZ]: readonly [number, number], pitch: number): boolean {
    const climb = Math.tan(pitch);
    return !this.stages.some(({ plan }) => {
      if (isOutdoors(plan)) return false;
      const top = elevationOf(this.house, plan) + plan.height;
      if (top < y) return false;
      const outlines = footprintOf(plan);
      for (let away = 0.5; y + away * climb < top; away += 0.5) {
        const point = { x: x + eyeX * away, y: z + eyeZ * away };
        if (outlines.some((outline) => contains(outline, point))) return true;
      }
      return false;
    });
  }

  private roofPoint(event: PointerEvent): RoofTouch | undefined {
    const building = this.house.buildings.find(({ id }) => id === this.roofId);
    if (!building || !this.pose) return undefined;
    const { left, top, width, height } = this.getBoundingClientRect();
    const ray = rayThrough(this.pose, this.bounds, width / height, [
      ((event.clientX - left) / width) * 2 - 1,
      1 - ((event.clientY - top) / height) * 2,
    ]);
    return touchRoof(this.house, building, ray, this.bounds.center[1] + this.bounds.half[1] + 12);
  }

  private announceRoof(type: string, event: PointerEvent): boolean {
    const detail = this.roofPoint(event);
    if (!detail) return false;
    return !this.dispatchEvent(new CustomEvent<RoofTouch>(type, { detail, cancelable: true }));
  }

  private press(event: PointerEvent): void {
    if (this.puller !== undefined) return;
    // Whoever listens says whether there is something to pull, or the picture turns.
    if (this.roofId && event.button === 0 && this.pointers.size === 0) {
      if (this.announceRoof("roof-press", event)) {
        this.puller = event.pointerId;
        (event.currentTarget as Element).setPointerCapture(event.pointerId);
        return;
      }
    }
    if (this.pointers.size === 0) this.travelled = 0;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }

  private drag(event: PointerEvent): void {
    if (this.puller === undefined) this.turn(event);
    else if (this.puller === event.pointerId) this.announceRoof("roof-drag", event);
  }

  private turn(event: PointerEvent): void {
    const before = this.pointers.get(event.pointerId);
    if (!before || !this.pose) return;
    const dx = event.clientX - before.x;
    const dy = event.clientY - before.y;
    this.trip = undefined;
    this.travelled += Math.hypot(dx, dy);
    if (this.travelled < TAP_DISTANCE && this.pointers.size === 1) return;
    // Only now, or a tap would never reach a button.
    const stage = event.currentTarget;
    if (stage instanceof Element && !stage.hasPointerCapture(event.pointerId)) {
      stage.setPointerCapture(event.pointerId);
    }
    const height = this.clientHeight || 1;
    if (this.pointers.size > 1) {
      const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const apart = Math.hypot(before.x - other.x, before.y - other.y);
        const now = Math.hypot(event.clientX - other.x, event.clientY - other.y);
        this.pose = zoomed(this.pose, now / (apart || 1));
      }
      // Both fingers move, so each of them counts half.
      this.pose = moved(this.pose, this.bounds, dx / 2 / height, dy / 2 / height);
    } else if (event.buttons > 1 || event.shiftKey) {
      this.pose = moved(this.pose, this.bounds, dx / height, dy / height);
    } else {
      this.pose = turned(this.pose, -dx * 0.008, dy * 0.006, this.hasHorizon);
    }
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.redraw();
  }

  private release(event: PointerEvent): void {
    if (this.puller !== undefined) {
      if (this.puller !== event.pointerId) return;
      this.puller = undefined;
      this.dispatchEvent(new CustomEvent("roof-drop"));
      return;
    }
    this.pointers.delete(event.pointerId);
  }

  private wheel(event: WheelEvent): void {
    event.preventDefault();
    if (!this.pose) return;
    this.trip = undefined;
    this.pose = zoomed(this.pose, Math.exp(-event.deltaY * 0.0015));
    this.redraw();
  }

  private prevent(event: Event): void {
    event.preventDefault();
  }
}

function renderBadge(badge: Badge): TemplateResult {
  if (badge.kind === "label") {
    return html`<div class="badge label">${badge.name}${badge.detail ? html`<small>${badge.detail}</small>` : nothing}</div>`;
  }
  const { name, icon, initials, color, tap } = badge;
  const classes = `badge ${badge.kind} ${badge.isOn ? "on" : ""}`;
  const dot = html`<span class="dot">${icon ? html`<rp-icon .path=${icon}></rp-icon>` : initials}</span>`;
  if (!tap) return html`<span class=${classes} title=${name}>${dot}</span>`;
  return html`
    <button
      class=${classes}
      style=${color ? `--badge-color:${color}` : ""}
      aria-label=${name}
      @click=${tap}
    >${dot}</button>
  `;
}

const upload = (renderer: Renderer, { solid, clear }: Meshes): readonly [Batch, Batch] => [
  renderer.batch(solid),
  renderer.batch(clear),
];

function extentOf(plan: Plan): MapArea {
  const points = [
    ...plan.rooms.flatMap(({ outline }) => outline),
    ...plan.walls.flatMap(({ begin, end }) => [begin, end]),
    ...plan.objects.map(({ x, y }) => ({ x, y })),
    ...plan.items.map(({ x, y }) => ({ x, y })),
  ];
  if (points.length === 0) return { x: 0, y: 0, width: 10, height: 8 };
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

/** A little more than the plan, as light would be smeared over everything beyond the edge. */
function areaOf(plan: Plan): MapArea {
  const { x, y, width, height } = extentOf(plan);
  return { x: x - 1, y: y - 1, width: width + 2, height: height + 2 };
}

function boundsOf(house: House, plans: readonly Plan[], isOpen: boolean): Bounds {
  const areas = plans.length > 0 ? plans.map(extentOf) : [{ x: 0, y: 0, width: 10, height: 8 }];
  const left = Math.min(...areas.map(({ x }) => x));
  const top = Math.min(...areas.map(({ y }) => y));
  const right = Math.max(...areas.map(({ x, width }) => x + width));
  const bottom = Math.max(...areas.map(({ y, height }) => y + height));
  const above = plans.filter((plan) => !isOutdoors(plan) && plan.level >= 0);
  const floors = above.map((plan) => elevationOf(house, plan));
  const tops = above.map((plan) => elevationOf(house, plan) + plan.height);
  const [low, high] = isOpen ? [0, 0.6] : [Math.min(0, ...floors), Math.max(0, ...tops)];
  const center: Vec3 = [(left + right) / 2, (low + high) / 2, (top + bottom) / 2];
  const half: Vec3 = [(right - left) / 2, (high - low) / 2, (bottom - top) / 2];
  const size = Math.hypot(right - left, bottom - top, high - low);
  return { center, half, radius: Math.max(2, size / 2) };
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-house-3d": House3d;
  }
}
