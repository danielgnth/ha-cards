import { html, LitElement, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { HomeAssistantGateway } from "#shared/gateway";
import type { RoomCardConfig } from "./card-config";
import { gatewayFor, type Hass } from "./hass";
import "#pages/room";

/** `type: custom:room-panels-card`: a room inside any regular dashboard. */
@customElement("room-panels-card")
export class RoomCard extends LitElement {
  @state() private gateway?: HomeAssistantGateway;
  @state() private config?: RoomCardConfig;

  static async getConfigElement(): Promise<HTMLElement> {
    await import("./card-editor");
    return document.createElement("room-panels-card-editor");
  }

  static async getStubConfig(hass: Hass): Promise<Pick<RoomCardConfig, "room">> {
    const [first] = await gatewayFor(hass).listRooms();
    return { room: first?.slug ?? "" };
  }

  set hass(hass: Hass) {
    this.gateway = gatewayFor(hass);
  }

  setConfig(config: RoomCardConfig): void {
    if (typeof config.room !== "string") throw new Error("Select a room");
    this.config = config;
  }

  getCardSize(): number {
    return 10;
  }

  getGridOptions(): Record<string, number | string> {
    return { columns: "full", min_columns: 6 };
  }

  protected override render(): TemplateResult {
    return html`<rp-room .gateway=${this.gateway} .slug=${this.config?.room}></rp-room>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "room-panels-card": RoomCard;
  }
}
