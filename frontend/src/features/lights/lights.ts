import { mdiLightbulbGroup } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { RoomEntity, RoomLighting } from "#shared/domain";
import { compactPopup, LazyPopup, RoomElement } from "#shared/session";
import type { BarButton } from "#shared/ui";
import type { LightTile } from "./light-tile";
import { lightTiles, powerButtons, renderLightTiles } from "./light-tiles";

/** One section for lights, with buttons for all of them. */
@customElement("rp-lights")
export class Lights extends RoomElement {
  static override styles = [
    lightTiles,
    css`
      :host {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) lighting!: RoomLighting;

  private readonly popup = new LazyPopup<string>(
    this,
    () => import("./dialog/light-dialog"),
    (id) => this.find(id) !== undefined,
  );
  /** All lights, for a room that shows only the heading. */
  private readonly list = new LazyPopup<true>(
    this,
    () => import("#shared/popup"),
    () => this.lighting.lights_collapsed,
  );

  /** The tiles watch their own light, this element only lays them out. */
  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const { name, lights_collapsed: isCollapsed } = this.lighting;
    const title = name ?? localize.text("light.title");
    const selected = this.find(this.popup.subject);
    return html`
      <rp-section
        .icon=${mdiLightbulbGroup}
        .heading=${title}
        .opensPopup=${isCollapsed}
        @heading-pressed=${this.expand}
      >
        <rp-button-bar
          slot="actions"
          .buttons=${this.buttons}
          @button-pressed=${this.switchAll}
        ></rp-button-bar>
        ${isCollapsed ? nothing : this.renderLights()}
      </rp-section>
      ${
        this.list.subject
          ? compactPopup(this.list, title, localize.text("popup.close"), this.renderLights())
          : nothing
      }
      ${
        selected
          ? html`<rp-light-dialog
              .session=${this.session}
              .light=${selected}
              @closed=${this.popup}
            ></rp-light-dialog>`
          : nothing
      }
    `;
  }

  private renderLights(): TemplateResult {
    return renderLightTiles(this.session, this.lighting.lights, this.open);
  }

  /** A single light needs them only if it is not shown itself. */
  private get buttons(): readonly BarButton[] {
    const { lights, lights_buttons, lights_collapsed } = this.lighting;
    if (!lights_buttons || (lights.length === 1 && !lights_collapsed)) return [];
    return powerButtons(this.session.localize, lights.length);
  }

  private switchAll({ detail }: CustomEvent<string>): void {
    const isOn = detail === "on";
    const ids = this.lighting.lights.map((light) => light.entity);
    const action = this.session.actions.setPower(ids, isOn);
    for (const tile of this.renderRoot.querySelectorAll("rp-light-tile")) tile.expect(isOn, action);
  }

  private expand(): void {
    void this.list.open(true);
  }

  private open(event: Event): void {
    void this.popup.open((event.currentTarget as LightTile).light.entity);
  }

  private find(id: string | undefined): RoomEntity | undefined {
    return this.lighting.lights.find(({ entity }) => entity === id);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-lights": Lights;
  }
}
