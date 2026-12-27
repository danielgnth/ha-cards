import {
  mdiCheck,
  mdiLightbulbGroupOff,
  mdiPlay,
  mdiToggleSwitch,
  mdiToggleSwitchOffOutline,
  mdiWindowShutter,
  mdiWindowShutterOpen,
} from "@mdi/js";
import { css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  displayName,
  type EntityState,
  type HouseAction,
  type HouseActionKey,
  isAvailable,
  isToggle,
  type RoomScene,
} from "#shared/domain";
import { OptimisticValue, RoomElement } from "#shared/session";
import { bigButton, buttonReset, cardSurface } from "#shared/ui";

/** Most actions have no visible result here, so the button says that it worked. */
const DONE_MS = 1_500;

const HOUSE_ICONS: Readonly<Record<HouseActionKey, string>> = {
  lights_off: mdiLightbulbGroupOff,
  covers_close: mdiWindowShutter,
  covers_open: mdiWindowShutterOpen,
};

/** One action: a switch with its state, or something that runs once. */
@customElement("rp-action-tile")
export class ActionTile extends RoomElement {
  static override styles = [
    buttonReset,
    cardSurface,
    bigButton,
    css`
      :host {
        display: flex;
        contain: content;
      }
      .card {
        text-align: center;
      }
      .card:active:not(:disabled) .icon {
        transform: scale(1.2);
      }
      .card:disabled {
        opacity: 0.5;
      }
      .name {
        display: -webkit-box;
        margin-top: 6px;
        font-size: 14px;
        font-weight: 500;
        line-height: 17px;
        white-space: normal;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
      }
      .has-status .name {
        margin-top: 4px;
        line-height: inherit;
        -webkit-line-clamp: 1;
      }
      .status {
        font-size: 12px;
        line-height: 15px;
      }
    `,
  ];

  /** One of these. */
  @property({ attribute: false }) action?: RoomScene;
  @property({ attribute: false }) houseAction?: HouseAction;

  @state() private isDone = false;
  private doneTimer = 0;
  private readonly power = new OptimisticValue<boolean>(this);

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearTimeout(this.doneTimer);
    this.isDone = false;
  }

  protected override entityIds(): readonly string[] {
    return this.action ? [this.action.entity] : [];
  }

  protected override render(): TemplateResult | typeof nothing {
    const { action, houseAction, session } = this;
    if (houseAction) {
      const name = session.localize.text(`actions.${houseAction.key}`);
      return this.renderButton(name, HOUSE_ICONS[houseAction.key], this.runForHouse);
    }
    if (!action) return nothing;
    const entity = this.entity(action.entity);
    return isToggle(action.entity)
      ? this.renderToggle(action, entity)
      : this.renderButton(displayName(action, entity), action.icon ?? mdiPlay, this.run, action);
  }

  private renderButton(
    name: string,
    icon: string,
    run: () => void,
    action?: RoomScene,
  ): TemplateResult {
    return html`
      <button class="card" style="--color:${action?.color ?? "var(--rp-accent)"}" @click=${run}>
        <span class="icon"><rp-icon .path=${this.isDone ? mdiCheck : icon}></rp-icon></span>
        <span class="name">${name}</span>
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  private renderToggle(action: RoomScene, entity: EntityState | undefined): TemplateResult {
    const { localize } = this.session;
    const isOn = this.power.resolve(entity?.state === "on", action.entity);
    const icon = action.icon ?? (isOn ? mdiToggleSwitch : mdiToggleSwitchOffOutline);
    const color = isOn ? (action.color ?? "var(--rp-accent)") : "var(--rp-text-muted)";
    const status = isAvailable(entity)
      ? localize.text(isOn ? "light.on" : "light.off")
      : localize.text("state.unavailable");
    return html`
      <button
        class="card has-status ${isOn ? "active" : ""}"
        style="--color:${color}"
        aria-pressed=${isOn}
        ?disabled=${!isAvailable(entity)}
        @click=${this.toggle}
      >
        <span class="icon"><rp-icon .path=${icon}></rp-icon></span>
        <span class="name">${displayName(action, entity)}</span>
        <span class="status">${status}</span>
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  private toggle(): void {
    if (!this.action) return;
    const { entity } = this.action;
    const turnOn = !this.power.resolve(this.entity(entity)?.state === "on", entity);
    void this.power.run(turnOn, this.session.actions.setPower([entity], turnOn));
  }

  private run(): void {
    if (this.action) void this.confirm(this.session.actions.activate(this.action.entity));
  }

  private runForHouse(): void {
    if (!this.houseAction) return;
    const { key, targets } = this.houseAction;
    const { actions } = this.session;
    void this.confirm(
      key === "lights_off"
        ? actions.setPower(targets, false)
        : actions.commandCovers(targets, key === "covers_open" ? "open" : "close"),
    );
  }

  private async confirm(action: Promise<boolean>): Promise<void> {
    if (!(await action) || !this.isConnected) return;
    this.isDone = true;
    window.clearTimeout(this.doneTimer);
    this.doneTimer = window.setTimeout(() => {
      this.isDone = false;
    }, DONE_MS);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-action-tile": ActionTile;
  }
}
