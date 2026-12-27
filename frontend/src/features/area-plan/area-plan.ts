import { mdiFloorPlan } from "@mdi/js";
import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  type CoverCommand,
  type EntityState,
  lightView,
  type Plan,
  type PlanBlock,
  planEntityIds,
  type RoomEntity,
} from "#shared/domain";
import { isOutdoorsPlan, type PlanViewTarget, roomAt } from "#shared/house";
import "#features/floorplan";
import { type LightTile, lightTiles, loadLightDialog, renderLightTiles } from "#features/lights";
import { compactPopup, LazyPopup, RoomElement } from "#shared/session";

@customElement("rp-area-plan")
export class AreaPlan extends RoomElement {
  static override styles = lightTiles;
  @property({ attribute: false }) section!: PlanBlock;
  @state() private shutter?: string | undefined;
  private view!: PlanViewTarget;
  private readonly popup = new LazyPopup<string>(this, loadLightDialog, (id) =>
    this.section.lights.some((l) => l.entity === id),
  );
  private readonly list = new LazyPopup<string>(
    this,
    () => import("#shared/popup"),
    (id) => this.inArea(id).length > 0,
  );
  private timer = 0;
  private held = false;
  private press?: { x: number; y: number };

  private get plan() {
    const [plan] = this.section.content.house.plans;
    if (!plan) throw new Error("Missing floor");
    return plan;
  }
  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has("section")) {
      this.view = this.viewOf(this.plan);
      if (this.shutter && !this.section.covers.some((i) => i.entity === this.shutter)) {
        this.shutter = undefined;
      }
    }
  }
  /** Close up if only a building or some areas are shown. After an update, their number may not be known yet. */
  private viewOf(plan: Plan): PlanViewTarget {
    const { content } = this.section;
    const planId = plan.id;
    if (content.close_up) return { kind: "building", planId, box: content.close_up };
    const areas = [...new Set(plan.rooms.flatMap(({ area }) => area ?? []))];
    const [areaId] = areas;
    if (content.is_whole === false && areaId) {
      if (areas.length === 1) return { kind: "area", planId, areaId };
      return { kind: "group", planId, group: { id: "", name: "", icon: null, areas } };
    }
    return { kind: content.outdoors || isOutdoorsPlan(plan) ? "outdoors" : "floor", planId };
  }
  protected override entityIds(): readonly string[] {
    const lights = new Set(this.section.lights.map((i) => i.entity));
    return planEntityIds(this.section).filter((id) => !lights.has(id));
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.cancel();
  }
  protected override render(): TemplateResult {
    const { section, session } = this;
    const { areas, house } = section.content;
    const { view } = this;
    const room = view.kind === "area" && areas.find(({ id }) => id === view.areaId);
    const title =
      section.name ?? (room ? room.name : (section.content.close_up?.name ?? this.plan.name));
    const states = new Map<string, EntityState>();
    for (const id of this.entityIds()) {
      const value = this.entity(id);
      if (value) states.set(id, value);
    }
    const selected = section.lights.find((i) => i.entity === this.popup.subject);
    const cover = section.covers.find((i) => i.entity === this.shutter);
    const area = this.list.subject;
    return html`
      <rp-section .icon=${mdiFloorPlan} .heading=${title}>
        <rp-floorplan .house=${house} .areas=${areas} .states=${states} .icons=${section.icons ?? {}} .lightReader=${session.entities} .view=${this.view} .temperatureUnit=${session.room.temperature_unit}
          @pointerdown=${this.start} @pointermove=${this.move} @pointerup=${this.cancel} @pointercancel=${this.cancel} @pointerleave=${this.cancel} @contextmenu=${this.menu}
          @light-toggle=${this.tapLight} @room-select=${this.tapRoom} @opening-select=${this.tapOpening}></rp-floorplan>
      </rp-section>
      ${area ? compactPopup(this.list, areas.find((a) => a.id === area)?.name ?? title, session.localize.text("popup.close"), renderLightTiles(session, this.inArea(area), this.tile)) : nothing}
      ${selected ? html`<rp-light-dialog .session=${session} .light=${selected} @closed=${this.popup}></rp-light-dialog>` : nothing}
      ${cover ? html`<rp-cover-dialog .session=${session} .cover=${cover} @cover-command=${this.command} @cover-position=${this.position} @closed=${this.closeCover}></rp-cover-dialog>` : nothing}`;
  }
  private command({ detail }: CustomEvent<CoverCommand>): void {
    if (this.shutter) void this.session.actions.commandCovers([this.shutter], detail);
  }
  private position({ detail }: CustomEvent<number>): void {
    if (this.shutter) void this.session.actions.setCoverPosition(this.shutter, detail);
  }
  private closeCover(): void {
    this.shutter = undefined;
  }
  private tapOpening({ detail }: CustomEvent<{ openingId: string }>): void {
    this.shutter = this.section.content.house.openings.find(
      (o) => o.id === detail.openingId,
    )?.shutter;
  }
  private tile(event: Event): void {
    void this.popup.open((event.currentTarget as LightTile).light.entity);
  }
  /** Where a lamp is. Several of them, in several rooms, may be on the same switch. */
  private areaOf(itemId: string | undefined): string | undefined {
    const item = this.plan.items.find(({ id }) => id === itemId);
    const area = item ? roomAt(this.plan, [item.x, item.y])?.area : undefined;
    return area ?? undefined;
  }
  private inArea(area: string): readonly RoomEntity[] {
    const lamps = this.plan.items.filter(
      ({ id, kind }) => kind === "light" && this.areaOf(id) === area,
    );
    return this.section.lights.filter(({ entity }) => lamps.some((lamp) => lamp.entity === entity));
  }
  private tapLight({ detail }: CustomEvent<{ entity: string; itemId?: string }>): void {
    if (this.held) return;
    const id = detail.entity;
    const area = this.areaOf(detail.itemId);
    if (this.section.tap === "room" && area) this.switchArea(area);
    else void this.session.actions.setPower([id], !lightView(this.entity(id)).isOn);
  }
  private tapRoom({ detail }: CustomEvent<{ areaId: string }>): void {
    if (!this.held && this.section.tap === "room" && detail.areaId) this.switchArea(detail.areaId);
  }
  private switchArea(area: string): void {
    const ids = this.inArea(area).map((i) => i.entity);
    if (ids.length)
      void this.session.actions.setPower(ids, !ids.some((id) => lightView(this.entity(id)).isOn));
  }
  private start(event: PointerEvent): void {
    this.cancel();
    this.held = false;
    if (event.isPrimary && event.button === 0) {
      const target = event.composedPath().find((node) => node instanceof HTMLButtonElement);
      this.press = { x: event.clientX, y: event.clientY };
      this.timer = window.setTimeout(() => this.hold(target), 500);
    }
  }
  private move(event: PointerEvent): void {
    if (this.press && Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y) > 10)
      this.cancel();
  }
  private cancel(): void {
    this.press = undefined;
    window.clearTimeout(this.timer);
  }
  private menu(event: Event): void {
    event.preventDefault();
    if (!this.held)
      this.hold(event.composedPath().find((node) => node instanceof HTMLButtonElement));
  }
  private hold(target: EventTarget | undefined): void {
    this.cancel();
    if (!(target instanceof Element)) return;
    const data = target.closest("button")?.dataset;
    const id = data?.["entity"];
    const area = id ? this.areaOf(data?.["item"]) : data?.["area"];
    if (id && this.section.tap === "light" && lightView(this.entity(id)).adjustable)
      void this.popup.open(id);
    else if (area) void this.list.open(area);
    this.held = true;
  }
}
