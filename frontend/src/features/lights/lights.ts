import { mdiLightbulb, mdiLightbulbGroup, mdiLightbulbOutline } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { RoomEntity, RoomLighting } from "#domain";
import { LazyPopup, RoomElement } from "#session";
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

  private selected?: RoomEntity;
  private readonly popup = new LazyPopup(this, () => import("./dialog/light-dialog"));
  /** All lights, for a room that shows only the heading. */
  private readonly list = new LazyPopup(this, () => import("#popup"));

  /** The tiles watch their own light, this element only lays them out. */
  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const { name, lights_collapsed: isCollapsed } = this.lighting;
    const title = name ?? localize.text("light.title");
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
        this.list.isOpen && isCollapsed
          ? html`<rp-popup
              .compact=${true}
              .heading=${title}
              .closeLabel=${localize.text("popup.close")}
              @closed=${this.closeList}
            >
              ${this.renderLights()}
            </rp-popup>`
          : nothing
      }
      ${
        this.popup.isOpen && this.selected
          ? html`<rp-light-dialog
              .session=${this.session}
              .light=${this.selected}
              @closed=${this.close}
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
    void this.list.open();
  }

  private closeList(): void {
    this.list.close();
  }

  private open(event: Event): void {
    this.selected = (event.currentTarget as LightTile).light;
    void this.popup.open();
  }

  private close(): void {
    this.popup.close();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-lights": Lights;
  }
}
