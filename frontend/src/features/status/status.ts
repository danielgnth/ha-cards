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
import { customElement, property, state } from "lit/decorators.js";
import type { HouseStatus, RoomSection, StatusCheck, StatusItem } from "#shared/domain";
import { compactPopup, type House, LazyPopup, RoomElement } from "#shared/session";
import { bigButton, buttonReset, cardSurface, evenRows } from "#shared/ui";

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
  @property({ attribute: false }) section!: Extract<RoomSection, { kind: "status" }>;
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
      .unclear {
        color: var(--rp-text-muted);
      }
    `,
  ];

  @state() private status?: HouseStatus;
  private readonly popup = new LazyPopup<StatusCheck>(
    this,
    () => import("#shared/popup"),
    (check) => this.section.status.checks.includes(check),
  );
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
    const { house } = this.session;
    const key = JSON.stringify(this.section.status);
    if (this.subscription?.key === key && this.subscription.house === house) return;
    this.subscription?.stop();
    this.status = undefined;
    this.subscription = {
      house,
      key,
      stop: house.watchStatus(this.section.status, (status) => {
        this.status = status;
      }),
    };
  }

  protected override render(): TemplateResult {
    const { localize } = this.session;
    const selected = this.popup.subject;
    return html`
      <rp-section .icon=${mdiHomeSearchOutline} .heading=${this.section.name ?? localize.text("status.title")}>
        <div class="checks" style=${evenRows(this.section.status.checks.length, 3)}>${this.section.status.checks.map((check) => this.renderCheck(check))}</div>
      </rp-section>
      ${
        selected
          ? compactPopup(
              this.popup,
              localize.text(`status.${selected}`),
              localize.text("popup.close"),
              this.renderItems(selected),
            )
          : nothing
      }
    `;
  }

  private renderCheck(check: StatusCheck): TemplateResult {
    const { localize } = this.session;
    const items = this.status?.[check] ?? [];
    const count = items.filter(({ unclear }) => !unclear).length;
    const text = count
      ? `${count} ${localize.text(`status.${check}_some`)}`
      : items.length > 0
        ? `${items.length} ${localize.text("status.unclear")}`
        : this.nothingIn(check);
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

  /** Without an answer, nobody knows whether that is good. */
  private nothingIn(check: StatusCheck): string {
    return this.status?.[check] ? this.session.localize.text(`status.${check}_none`) : "…";
  }

  private renderItems(check: StatusCheck): TemplateResult | string {
    const items = this.status?.[check] ?? [];
    if (items.length === 0) return this.nothingIn(check);
    return html`
      <ul style="--color:${COLORS[check]}">
        ${items.map((item) => this.renderItem(item))}
      </ul>
    `;
  }

  private renderItem({ name, area, value, unclear }: StatusItem): TemplateResult {
    const { localize } = this.session;
    const level = typeof value === "number" ? localize.percent(Math.round(value)) : value;
    const shown = unclear ? localize.text("state.unavailable") : level;
    return html`
      <li>
        <div class="item">
          <div>${name}</div>
          ${area ? html`<div class="area">${area}</div>` : nothing}
        </div>
        ${shown ? html`<span class="value ${unclear ? "unclear" : ""}">${shown}</span>` : nothing}
      </li>
    `;
  }

  private open(event: Event): void {
    const { check } = (event.currentTarget as HTMLElement).dataset;
    void this.popup.open(check as StatusCheck);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-status": Status;
  }
}
