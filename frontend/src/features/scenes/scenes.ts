import { mdiLamps, mdiPalette } from "@mdi/js";
import { css, html, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { RoomSection } from "#domain";
import { activeSceneId, displayName, type RoomScene } from "#domain";
import { OptimisticValue, RoomElement } from "#session";
import { bigButton, buttonReset, cardSurface, evenRows } from "#ui";

@customElement("rp-scenes")
export class Scenes extends RoomElement {
  @property({ attribute: false }) section!: Extract<RoomSection, { kind: "scenes" }>;
  static override styles = [
    buttonReset,
    cardSurface,
    bigButton,
    css`
      :host {
        display: block;
      }
      .scenes {
        display: flex;
        flex-wrap: wrap;
        gap: var(--rp-gap);
      }
      .card:active .icon {
        transform: scale(1.2);
      }
      .name {
        margin-top: 10px;
        font-size: 15px;
      }
    `,
  ];

  private readonly active = new OptimisticValue<string | undefined>(this);

  protected override entityIds(): readonly string[] {
    return this.section.scenes.map((scene) => scene.entity);
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const reported = activeSceneId(this.section.scenes, (id) => this.entity(id));
    const active = this.active.resolve(reported, this.session.room.slug);
    return html`
      <rp-section .icon=${mdiLamps} .heading=${this.section.name ?? localize.text("scene.title")}>
        <div class="scenes" style=${evenRows(this.section.scenes.length)}>
          ${this.section.scenes.map((scene) => this.renderScene(scene, scene.entity === active))}
        </div>
      </rp-section>
    `;
  }

  private renderScene(scene: RoomScene, isActive: boolean): TemplateResult {
    return html`
      <button
        class="card ${isActive ? "active" : ""}"
        aria-pressed=${isActive}
        data-entity=${scene.entity}
        style="--color:${scene.color ?? "var(--rp-accent)"}"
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
    if (entityId) void this.active.run(entityId, this.session.actions.activate(entityId));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-scenes": Scenes;
  }
}
