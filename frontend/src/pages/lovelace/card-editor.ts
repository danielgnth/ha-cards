import { html, LitElement, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { RoomSummary } from "#shared/domain";
import type { RoomCardConfig } from "./card-config";
import { gatewayFor, type Hass } from "./hass";

@customElement("room-panels-card-editor")
export class RoomCardEditor extends LitElement {
  @state() private rooms: readonly RoomSummary[] = [];
  @state() private config?: RoomCardConfig;
  @state() private currentHass?: Hass;

  set hass(hass: Hass) {
    if (!this.currentHass) void this.loadRooms(hass);
    this.currentHass = hass;
  }

  setConfig(config: RoomCardConfig): void {
    this.config = config;
  }

  protected override render(): TemplateResult {
    const schema = [
      {
        name: "room",
        required: true,
        selector: {
          select: {
            mode: "dropdown",
            options: this.rooms.map(({ slug, name }) => ({ value: slug, label: name })),
          },
        },
      },
    ];
    return html`
      <ha-form
        .hass=${this.currentHass}
        .data=${this.config}
        .schema=${schema}
        .computeLabel=${roomLabel}
        @value-changed=${this.changeConfig}
      ></ha-form>
    `;
  }

  private async loadRooms(hass: Hass): Promise<void> {
    this.rooms = await gatewayFor(hass).listRooms();
  }

  private changeConfig(event: CustomEvent<{ value: RoomCardConfig }>): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        bubbles: true,
        composed: true,
        detail: { config: event.detail.value },
      }),
    );
  }
}

const roomLabel = (): string => "Room";
