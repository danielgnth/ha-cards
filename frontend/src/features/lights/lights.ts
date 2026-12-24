import { mdiLightbulb, mdiLightbulbGroup, mdiLightbulbOutline } from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import type { RoomEntity } from "#domain";
import { LazyPopup, RoomElement } from "#session";
import { type BarButton, evenRows } from "#ui";
import type { LightTile } from "./light-tile";
import "./light-tile";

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

  private selected?: RoomEntity;
  private readonly popup = new LazyPopup(this, () => import("./dialog/light-dialog"));
  /** All lights, for a room that shows only the heading. */
  private readonly list = new LazyPopup(this, () => import("#popup"));

  /** The tiles watch their own light, this element only lays them out. */
  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override render(): TemplateResult {
    const { room, localize } = this.session;
    const title = localize.text("light.title");
    const isCollapsed = room.lights_collapsed;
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
    return html`
      <div class="lights" style=${evenRows(this.session.room.lights.length)}>
        ${this.session.room.lights.map(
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
    const { room, localize } = this.session;
    const isSingle = room.lights.length === 1;
    if (!room.lights_buttons || (isSingle && !room.lights_collapsed)) return [];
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
    const { room, actions } = this.session;
    const isOn = detail === "on";
    const action = actions.setPower(
      room.lights.map((light) => light.entity),
      isOn,
    );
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
