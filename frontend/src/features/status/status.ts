import {
  mdiAlarmLight,
  mdiBatteryAlertVariantOutline,
  mdiHomeSearchOutline,
  mdiLightbulbGroup,
  mdiLockOpenVariantOutline,
  mdiPackageUp,
  mdiWindowOpenVariant,
} from "@mdi/js";
import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { HouseStatus, StatusCheck, StatusItem } from "#domain";
import { type House, LazyPopup, RoomElement } from "#session";
import { bigButton, buttonReset, cardSurface, evenRows } from "#ui";

const ICONS: Readonly<Record<StatusCheck, string>> = {
  batteries: mdiBatteryAlertVariantOutline,
  openings: mdiWindowOpenVariant,
  locks: mdiLockOpenVariantOutline,
  alarms: mdiAlarmLight,
  lights: mdiLightbulbGroup,
  updates: mdiPackageUp,
};

const COLORS: Readonly<Record<StatusCheck, string>> = {
  batteries: "var(--rp-warm)",
  openings: "var(--rp-warm)",
  locks: "var(--rp-warm)",
  alarms: "#ff6b5e",
  lights: "var(--rp-light)",
  updates: "var(--rp-accent)",
};

/** What needs attention in the whole house. A tap on a card lists it in a popup. */
@customElement("rp-status")
export class Status extends RoomElement {
  static override styles = [
    buttonReset,
    cardSurface,
    bigButton,
    css`
      :host {
        display: block;
      }
      .checks {
        display: flex;
        flex-wrap: wrap;
        gap: var(--rp-gap);
      }
      .card {
        flex-basis: max(128px, var(--share));
        text-align: center;
      }
      .name {
        margin-top: 4px;
        font-size: 14px;
        font-weight: 500;
      }
      .status {
        font-size: 12px;
        line-height: 15px;
      }
      .active .status {
        color: var(--color);
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 48px;
        border-top: 1px solid var(--rp-border);
      }
      li:first-child {
        border-top: 0;
      }
      .item {
        flex: 1;
        min-width: 0;
      }
      .area {
        color: var(--rp-text-muted);
        font-size: 13px;
      }
      .value {
        flex: none;
        color: var(--color);
        font-weight: 500;
      }
    `,
  ];

  @state() private status?: HouseStatus;
  @state() private selected?: StatusCheck;
  private readonly popup = new LazyPopup(this, () => import("#popup"));
  private subscription?: {
    readonly house: House;
    readonly key: string;
    readonly stop: () => void;
  };

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.subscription?.stop();
    this.subscription = undefined;
  }

  /** Home Assistant sends the result, not the entities. */
  protected override entityIds(): readonly string[] {
    return [];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (!this.isConnected) return;
    const { house, room } = this.session;
    const key = JSON.stringify(room.status);
    if (this.subscription?.key === key && this.subscription.house === house) return;
    this.subscription?.stop();
    this.status = undefined;
    this.subscription = {
      house,
      key,
      stop: house.watchStatus(room.status, (status) => {
        this.status = status;
      }),
    };
  }

  protected override render(): TemplateResult {
    const { room, localize } = this.session;
    const { selected } = this;
    const items = (selected && this.status?.[selected]) ?? [];
    return html`
      <rp-section .icon=${mdiHomeSearchOutline} .heading=${localize.text("status.title")}>
        <div class="checks" style=${evenRows(room.status.checks.length, 3)}>${room.status.checks.map((check) => this.renderCheck(check))}</div>
      </rp-section>
      ${
        this.popup.isOpen && selected
          ? html`<rp-popup
              .compact=${true}
              .heading=${localize.text(`status.${selected}`)}
              .closeLabel=${localize.text("popup.close")}
              @closed=${this.close}
            >
              ${
                items.length > 0
                  ? html`<ul style="--color:${COLORS[selected]}">
                      ${items.map((item) => this.renderItem(item))}
                    </ul>`
                  : localize.text(`status.${selected}_none`)
              }
            </rp-popup>`
          : nothing
      }
    `;
  }

  private renderCheck(check: StatusCheck): TemplateResult {
    const { localize } = this.session;
    const count = this.status?.[check]?.length;
    const text = count
      ? `${count} ${localize.text(`status.${check}_some`)}`
      : count === undefined
        ? "…"
        : localize.text(`status.${check}_none`);
    return html`
      <button
        class="card ${count ? "active" : ""}"
        style="--color:${count ? COLORS[check] : "var(--rp-text-muted)"}"
        aria-haspopup="dialog"
        data-check=${check}
        @click=${this.open}
      >
        <span class="icon"><rp-icon .path=${ICONS[check]}></rp-icon></span>
        <span class="name">${localize.text(`status.${check}`)}</span>
        <span class="status">${text}</span>
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  private renderItem({ name, area, value }: StatusItem): TemplateResult {
    const shown =
      typeof value === "number" ? this.session.localize.percent(Math.round(value)) : value;
    return html`
      <li>
        <div class="item">
          <div>${name}</div>
          ${area ? html`<div class="area">${area}</div>` : nothing}
        </div>
        ${shown ? html`<span class="value">${shown}</span>` : nothing}
      </li>
    `;
  }

  private open(event: Event): void {
    this.selected = (event.currentTarget as HTMLElement).dataset["check"] as StatusCheck;
    void this.popup.open();
  }

  private close(): void {
    this.popup.close();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-status": Status;
  }
}
