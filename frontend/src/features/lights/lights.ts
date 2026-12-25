import { mdiLightbulb, mdiLightbulbGroup, mdiLightbulbOutline } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { RoomEntity, RoomLighting } from "#domain";
import { compactPopup, LazyPopup, RoomElement } from "#session";
import { type BarButton, evenRows } from "#ui";
import type { LightTile } from "./light-tile";
import "./light-tile";

/** One section for lights, with buttons for all of them. */
@customElement("rp-lights")
export class Lights extends RoomElement {
  static override styles = css`
    :host {
      display: block;
    }
    .lights {
      display: flex;
      flex-wrap: wrap;
      gap: var(--rp-gap);
    }
    rp-light-tile {
      flex: 1 1 max(96px, var(--share));
      min-width: 0;
    }
  `;

  @property({ attribute: false }) lighting!: RoomLighting;

  private readonly popup = new LazyPopup<string>(
    this,
    () => import("./dialog/light-dialog"),
    (id) => this.find(id) !== undefined,
  );
  /** All lights, for a room that shows only the heading. */
  private readonly list = new LazyPopup<true>(
    this,
    () => import("#popup"),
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
    const { lights } = this.lighting;
    return html`
      <div class="lights" style=${evenRows(lights.length)}>
        ${lights.map(
          (light) =>
            html`<rp-light-tile
              .session=${this.session}
              .light=${light}
              @light-selected=${this.open}
            ></rp-light-tile>`,
        )}
      </div>
    `;
  }

  /** A single light needs them only if it is not shown itself. */
  private get buttons(): readonly BarButton[] {
    const { localize } = this.session;
    const { lights, lights_buttons, lights_collapsed } = this.lighting;
    const isSingle = lights.length === 1;
    if (!lights_buttons || (isSingle && !lights_collapsed)) return [];
    const off = localize.text("light.off");
    const on = localize.text("light.on");
    return [
      {
        key: "off",
        icon: mdiLightbulbOutline,
        label: isSingle ? off : localize.text("light.all_off"),
        short: off,
      },
      {
        key: "on",
        icon: mdiLightbulb,
        label: isSingle ? on : localize.text("light.all_on"),
        short: on,
      },
    ];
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
