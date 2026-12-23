import { mdiLamps, mdiPalette } from "@mdi/js";
import { css, html, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { activeSceneId, displayName, type RoomScene } from "#domain";
import { OptimisticValue, RoomElement } from "#session";
import { buttonReset, cardSurface } from "#ui";

@customElement("rp-scenes")
export class Scenes extends RoomElement {
  static override styles = [
    buttonReset,
    cardSurface,
    css`
      :host {
        display: block;
      }
      .scenes {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
        gap: var(--rp-gap);
      }
      .card {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        padding: 12px 8px;
        overflow: hidden;
        font-size: 15px;
        --rp-ripple-color: var(--scene-color, var(--rp-accent));
      }
      .card::before {
        content: "";
        position: absolute;
        inset: 0;
        background: rgba(255, 200, 0, 0.07);
        opacity: 0;
        transition: opacity 180ms ease-in-out;
      }
      .card[aria-pressed="true"]::before {
        opacity: 1;
      }
      .card:active .icon {
        transform: scale(1.2);
      }
      .icon {
        position: relative;
        display: flex;
        padding: 7px;
        color: var(--scene-color, var(--rp-accent));
        transition: transform 180ms ease-in-out;
        --rp-icon-size: 28px;
      }
      .icon::before {
        content: "";
        position: absolute;
        inset: 0;
        border-radius: 50%;
        background: currentColor;
        opacity: 0.12;
      }
      .name {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `,
  ];

  private readonly active = new OptimisticValue<string | undefined>(this);

  protected override entityIds(): readonly string[] {
    return this.session.room.scenes.map((scene) => scene.entity);
  }

  protected override render(): TemplateResult {
    const { room, localize } = this.session;
    const active = this.active.resolve(activeSceneId(room.scenes, (id) => this.entity(id)));
    return html`
      <rp-section .icon=${mdiLamps} .heading=${localize.text("scene.title")}>
        <div class="scenes">
          ${room.scenes.map((scene) => this.renderScene(scene, scene.entity === active))}
        </div>
      </rp-section>
    `;
  }

  private renderScene(scene: RoomScene, isActive: boolean): TemplateResult {
    return html`
      <button
        class="card"
        aria-pressed=${isActive}
        data-entity=${scene.entity}
        style=${styleMap({ "--scene-color": scene.color })}
        @click=${this.activate}
      >
        <span class="icon"><rp-icon .path=${scene.icon ?? mdiPalette}></rp-icon></span>
        <span class="name">${displayName(scene, this.entity(scene.entity))}</span>
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  private activate(event: Event): void {
    const entityId = (event.currentTarget as HTMLElement).dataset["entity"];
    if (entityId) void this.active.run(entityId, this.session.actions.activateScene(entityId));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-scenes": Scenes;
  }
}
