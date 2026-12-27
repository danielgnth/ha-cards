import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { Box3, Raycaster, Vector2, Vector3 } from "three";
import type {
  AreaInfo,
  EntityStates,
  House,
  Plan,
  RoomSummary,
  Surroundings,
} from "#shared/domain";
import { type Ground, groundOf, LEVEL } from "#shared/house";
import { buttonReset, tokens } from "#shared/ui";
import { type Badge, badgesOf } from "./badges";
import { isOutdoors } from "./building";
import { poseOf, subjectOf, Viewpoint } from "./camera";
import { Model, shownHouse } from "./model";
import { type RoofTouch, touchRoof } from "./roof-touch";
import { type SunPlace, sunNow, sunOf } from "./sun";
import type { Backdrop } from "./terrain";
import { World } from "./world";

const INNER_WALLS = 1.15;
const FRONT_WALLS = 0.22;
/** From above into a floor, and from the side at the whole house. */
const PITCH = { floor: 0.95, house: 0.5, sky: 0.17 } as const;
/** Where shadows end, in sizes of the house. */
const SHADOWS = { studio: 1.1, landscape: 2 } as const;

/** What needs everything to be built again. */
const BUILT = ["house", "planId", "chosenPart", "backdrop", "surroundings"] as const;

/** What one has to go somewhere else for. */
const ELSEWHERE = ["planId", "areaId"] as const;

/** What the marks on top depend on, apart from the house. */
const MARKED = ["states", "planId", "areas", "roofId", "temperatureUnit", "panels"] as const;

/** Everything that needs a canvas, and is gone with it. */
interface Picture {
  readonly world: World;
  readonly viewpoint: Viewpoint;
  model?: Model;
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
  /** What displays on the walls can show. */
  @property({ attribute: false }) panels: readonly RoomSummary[] = [];
  /** The floor one looks into. Nothing, or the plan of outdoors, for everything with its roofs. */
  @property({ attribute: false }) planId: string | null = null;
  /** The area to look at closely, on the floor that is open. */
  @property({ attribute: false }) areaId?: string | undefined;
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
  /** Whether the way of the sun is drawn over the plot. Where it is throughout the day. */
  @property({ attribute: false }) hasSunPath = true;
  @property({ attribute: false }) sunDay: readonly SunPlace[] = [];
  @property({ attribute: false }) temperatureUnit = "°C";
  @property({ attribute: false }) unavailableText = "";
  @state() private hasFailed = false;
  @query("canvas") private canvas?: HTMLCanvasElement;

  private picture?: Picture | undefined;
  private ground: Ground = LEVEL;
  private frame = 0;
  private life = 0;
  private badges: readonly Badge[] = [];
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
    this.drop();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.picture?.model?.dispose();
    this.picture?.viewpoint.dispose();
    this.picture?.world.dispose();
    this.picture = undefined;
    // A canvas never gets its context back.
    this.life++;
  }

  private get opened(): Plan | undefined {
    const plan = this.house.plans.find(({ id }) => id === this.planId);
    return plan && !isOutdoors(plan) ? plan : undefined;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const isMoved = changed.has("house") || changed.has("surroundings");
    if (isMoved) this.ground = groundOf(this.house, this.surroundings);
    if (isMoved || MARKED.some((name) => changed.has(name))) {
      const { opened, areas, states, temperatureUnit, ground } = this;
      this.badges = this.roofId
        ? []
        : badgesOf(
            shownHouse(this.house, opened),
            areas,
            states,
            opened,
            temperatureUnit,
            ground,
            this.panels,
          );
    }
  }

  protected override render(): TemplateResult {
    if (this.hasFailed) return html`<div class="sorry">${this.unavailableText}</div>`;
    return html`
      <div class="stage" @wheel=${this.prevent} @contextmenu=${this.prevent}>
        ${keyed(
          this.life,
          html`<canvas
            aria-hidden="true"
            @pointerdown=${this.press}
            @pointermove=${this.pull}
            @pointerup=${this.release}
            @pointercancel=${this.release}
            @lostpointercapture=${this.release}
            @webglcontextrestored=${this.recover}
          ></canvas>`,
        )}
        ${this.badges.map(renderBadge)}
      </div>
    `;
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (this.hasFailed || !this.isConnected || !this.canvas) return;
    const isNew = !this.picture;
    try {
      this.picture ??= {
        world: new World(this.canvas),
        viewpoint: new Viewpoint(this.canvas, () => this.redraw()),
      };
    } catch {
      this.hasFailed = true;
      return;
    }
    if (isNew || BUILT.some((name) => changed.has(name))) this.build(this.picture, changed);
    else if (changed.has("sunDay")) this.drawSunDay(this.picture);
    else if (changed.has("areaId")) this.lookAt(this.picture, false);
    const { model, world } = this.picture;
    if (model?.follow(this.states)) world.castShadows();
    if (model) this.light(world, model);
    this.redraw();
  }

  private get ratio(): number {
    return this.clientWidth / (this.clientHeight || 1) || 1;
  }

  private build(picture: Picture, changed: PropertyValues<this>): void {
    const { house, opened, ground, backdrop, surroundings, chosenPart, ratio } = this;
    const { world, viewpoint } = picture;
    picture.model?.dispose();
    const model = new Model(
      { house, opened, ground, backdrop, surroundings, chosenPart },
      world.look,
      world.sharpness,
    );
    picture.model = model;
    world.show(model.group);
    const isFirst = !viewpoint.isPlaced;
    viewpoint.resize(ratio);
    viewpoint.frame(model.subject, ratio, model.hasHorizon);
    const way = this.drawSunDay(picture);
    // With a sky, one looks up to the sun, and otherwise down at the house.
    const isOther =
      changed.has("backdrop") && (backdrop === "sky") !== (changed.get("backdrop") === "sky");
    if (!isFirst && !ELSEWHERE.some((name) => changed.has(name)) && !isOther) return;
    this.lookAt(picture, isFirst, way);
  }

  /** Goes to where everything that matters is in the picture. */
  private lookAt({ viewpoint, model }: Picture, isAtOnce: boolean, way: Vector3[] = []): void {
    if (!model) return;
    const { opened, areaId, ratio } = this;
    const room = opened && areaId ? roomBox(opened, areaId) : undefined;
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pitch = opened ? PITCH.floor : way.length > 0 ? PITCH.sky : PITCH.house;
    const subject = room ? subjectOf(room) : model.subject;
    viewpoint.flyTo(poseOf(subject, pitch, ratio, way), isAtOnce || isCalm);
  }

  /** Returns what of it has to be in the picture. */
  private drawSunDay({ world, model }: Picture): Vector3[] {
    if (!model?.hasHorizon || this.backdrop !== "sky") return [];
    const way = world.followSun(this.sunDay, this.house.north, model.subject.sphere);
    return this.hasSunPath ? way : [];
  }

  private light(world: World, model: Model): void {
    const { house, opened, backdrop } = this;
    const { heights } = world.look;
    const inner = this.hasHighWalls ? opened?.height : INNER_WALLS;
    if (opened) heights.value.set(opened.height, inner ?? INNER_WALLS, FRONT_WALLS);
    else heights.value.setScalar(0);
    const turnedBy = house.buildings.find(({ id }) => id === opened?.building)?.angle ?? 0;
    const state = this.states.get("sun.sun");
    const place = this.sun ?? sunNow(state);
    const sun = sunOf(place, house.north - turnedBy, state?.state === "below_horizon");
    const hasSky = model.hasHorizon && backdrop === "sky";
    world.light(
      { sun, hasSky, hasSunPath: this.hasSunPath, isIndoors: opened !== undefined },
      model.subject.sphere,
      model.hasHorizon ? SHADOWS.landscape : SHADOWS.studio,
    );
  }

  /** The graphics card was reset. three.js brings back everything but the picture itself. */
  private recover(): void {
    this.picture?.world.castShadows();
    this.redraw();
  }

  /** One that is waiting is never put off, or nothing would be drawn while the sun moves. */
  private redraw(): void {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw(): void {
    const { clientWidth: width, clientHeight: height, picture } = this;
    if (!picture?.model || width === 0 || height === 0) return;
    const { world, viewpoint, model } = picture;
    viewpoint.resize(width / height);
    const isMoving = viewpoint.proceed();
    if (model.hasHorizon) viewpoint.stayAbove(this.ground.at);
    const { towards } = viewpoint;
    world.look.eye.value.set(towards.x, towards.z).normalize();
    model.lookFrom(viewpoint);
    world.draw(viewpoint.camera, width, height);
    this.placeBadges(viewpoint, model, width, height);
    if (isMoving) this.redraw();
  }

  private placeBadges(
    { camera, towards }: Viewpoint,
    model: Model,
    width: number,
    height: number,
  ): void {
    const elements = this.renderRoot.querySelectorAll<HTMLElement>(".badge");
    this.badges.forEach((badge, i) => {
      const element = elements[i];
      if (!element) return;
      const { x, y, z } = new Vector3(...badge.at).project(camera);
      // Beyond that, it is behind whoever looks.
      element.style.visibility = z < 1 ? "visible" : "hidden";
      element.style.opacity = model.isSeen(badge.at, towards) ? "1" : "0.25";
      const place = `${((x + 1) / 2) * width}px, ${((1 - y) / 2) * height}px`;
      element.style.transform = `translate(${place}) translate(-50%, -50%)`;
    });
  }

  private roofPoint(event: PointerEvent): RoofTouch | undefined {
    const building = this.house.buildings.find(({ id }) => id === this.roofId);
    const { picture } = this;
    if (!building || !picture?.model) return undefined;
    const { left, top, width, height } = this.getBoundingClientRect();
    const at = new Vector2(
      ((event.clientX - left) / width) * 2 - 1,
      1 - ((event.clientY - top) / height) * 2,
    );
    const caster = new Raycaster();
    caster.setFromCamera(at, picture.viewpoint.camera);
    const from = caster.ray.origin.toArray();
    const direction = caster.ray.direction.toArray();
    return touchRoof(
      this.house,
      building,
      { from, direction },
      picture.model.subject.box.max.y + 12,
    );
  }

  private announceRoof(type: string, event: PointerEvent): boolean {
    const detail = this.roofPoint(event);
    if (!detail) return false;
    return !this.dispatchEvent(new CustomEvent<RoofTouch>(type, { detail, cancelable: true }));
  }

  /** Whoever listens says whether there is something to pull, or the picture turns. */
  private press(event: PointerEvent): void {
    if (this.puller !== undefined) event.stopImmediatePropagation();
    else if (this.roofId && event.button === 0 && event.isPrimary) {
      if (!this.announceRoof("roof-press", event)) return;
      this.puller = event.pointerId;
      this.canvas?.setPointerCapture(event.pointerId);
      event.stopImmediatePropagation();
    }
  }

  private pull(event: PointerEvent): void {
    if (this.puller === event.pointerId) this.announceRoof("roof-drag", event);
  }

  private release(event: PointerEvent): void {
    if (this.puller === event.pointerId) this.drop();
  }

  private drop(): void {
    if (this.puller === undefined) return;
    this.puller = undefined;
    this.dispatchEvent(new CustomEvent("roof-drop"));
  }

  private prevent(event: Event): void {
    event.preventDefault();
  }
}

/** The space that the rooms of an area take up. */
function roomBox(plan: Plan, areaId: string): Box3 | undefined {
  const corners = plan.rooms.flatMap(({ area, outline }) => (area === areaId ? outline : []));
  if (corners.length === 0) return undefined;
  const box = new Box3();
  for (const { x, y } of corners) box.expandByPoint(new Vector3(x, 0, y));
  box.max.y = INNER_WALLS;
  return box;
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

declare global {
  interface HTMLElementTagNameMap {
    "rp-house-3d": House3d;
  }
}
