import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { PanelNotification, Room, RoomEntity } from "#domain";
import { createRoomActions, type HomeAssistantGateway, type Unsubscribe } from "#gateway";
import { createLocalizer } from "#i18n";
import { EntityStore, type RoomSession } from "#session";
import { isModalOpen } from "#ui";
import "#features";

/**
 * What Home Assistant wants to tell this room, on top of everything else. Fires
 * `announcement` with the address of the speech, for whoever has a speaker.
 */
@customElement("rp-notification-center")
export class NotificationCenter extends LitElement {
  static override styles = css`
    :host {
      display: contents;
    }
    dialog {
      position: fixed;
      z-index: 2;
      inset: 8px 8px auto;
      box-sizing: border-box;
      width: auto;
      max-width: 560px;
      max-height: calc(100vh - 16px);
      margin: 0 auto;
      padding: 0;
      overflow-x: hidden;
      overflow-y: auto;
      border: 0;
      outline: none;
      background: none;
      color: inherit;
    }
    dialog::backdrop {
      background: none;
    }
    rp-notification + rp-notification {
      margin-top: 8px;
    }
  `;

  @property({ attribute: false }) gateway?: HomeAssistantGateway;
  /** The one this display belongs to, whatever tab is open. */
  @property({ attribute: false }) room!: Room;

  @state() private notifications: readonly PanelNotification[] = [];
  @state() private openCamera?: RoomEntity | undefined;
  @query("dialog") private readonly dialog!: HTMLDialogElement;
  private session!: RoomSession;
  private readonly entities = new EntityStore();
  private source?: { readonly gateway: HomeAssistantGateway; readonly slug: string } | undefined;
  private stopWatching?: Unsubscribe | undefined;
  private cameras?: { readonly key: string; readonly stop: Unsubscribe } | undefined;
  private known: ReadonlySet<string> = new Set();
  private readonly announced = new Set<string>();

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    const { gateway, room } = this;
    if (!gateway || !this.isConnected) return;
    if (changed.has("room") || changed.has("gateway")) {
      this.session = {
        room,
        entities: this.entities,
        actions: createRoomActions(gateway, () => undefined),
        house: gateway,
        localize: createLocalizer(room.language),
      };
    }
    if (this.source?.gateway === gateway && this.source.slug === room.slug) return;
    this.stop();
    this.source = { gateway, slug: room.slug };
    this.stopWatching = gateway.watchNotifications(room.slug, (notifications) =>
      this.receive(gateway, notifications),
    );
  }

  protected override updated(): void {
    const ids = new Set(this.notifications.map(({ id }) => id));
    const hasNew = [...ids].some((id) => !this.known.has(id));
    this.known = ids;
    if (ids.size === 0) this.dialog?.close();
    else if (hasNew && isModalOpen()) this.placeAbovePopup();
    else if (!this.dialog.open) this.placeAbovePage();
  }

  protected override render(): TemplateResult | typeof nothing {
    if (!this.session) return nothing;
    return html`
      <dialog tabindex="-1" @click=${this.pressBackdrop} @cancel=${this.cancel}>
        ${repeat(
          this.notifications,
          ({ id }) => id,
          (notification) => this.renderNotification(notification),
        )}
      </dialog>
      ${
        this.openCamera
          ? html`<rp-camera-popup
              .session=${this.session}
              .camera=${this.openCamera}
              @closed=${this.closeCamera}
            ></rp-camera-popup>`
          : nothing
      }
    `;
  }

  private renderNotification(notification: PanelNotification): TemplateResult {
    const { id, camera } = notification;
    return html`
      <rp-notification
        data-id=${id}
        .session=${this.session}
        .notification=${notification}
        @notification-closed=${this.dismiss}
        @notification-opened=${this.showCamera}
      >
        ${
          camera
            ? html`<rp-camera-tile
                data-id=${id}
                .session=${this.session}
                .camera=${camera}
                .isPaused=${this.openCamera !== undefined}
                @camera-selected=${this.showCamera}
              ></rp-camera-tile>`
            : nothing
        }
      </rp-notification>
    `;
  }

  private receive(
    gateway: HomeAssistantGateway,
    notifications: readonly PanelNotification[],
  ): void {
    this.notifications = notifications;
    this.watchCameras(gateway);
    for (const { audio } of notifications) {
      if (!audio || this.announced.has(audio)) continue;
      this.announced.add(audio);
      this.dispatchEvent(
        new CustomEvent("announcement", { bubbles: true, composed: true, detail: audio }),
      );
    }
  }

  /** Their pictures need a token, which is part of the state. */
  private watchCameras(gateway: HomeAssistantGateway): void {
    const ids = this.notifications.flatMap(({ camera }) => camera?.entity ?? []);
    if (this.openCamera) ids.push(this.openCamera.entity);
    const wanted = [...new Set(ids)].sort();
    const key = wanted.join();
    if (key === (this.cameras?.key ?? "")) return;
    this.cameras?.stop();
    this.cameras = {
      key,
      stop: gateway.watchEntities(wanted, {
        onSnapshot: (states) => this.entities.replace(states),
        onChanges: (changes) => this.entities.apply(changes),
      }),
    };
  }

  /** Not with `show()`, which would take the focus from whatever has it. */
  private placeAbovePage(): void {
    this.dialog.close();
    this.dialog.setAttribute("open", "");
  }

  /** A popup makes everything else inert, except for one that opens after it. */
  private placeAbovePopup(): void {
    this.dialog.close();
    this.dialog.showModal();
    this.dialog.focus();
  }

  /** Back to the popup. The notifications are behind it now. */
  private pressBackdrop(event: Event): void {
    if (event.target === this.dialog) this.placeAbovePage();
  }

  private cancel(event: Event): void {
    event.preventDefault();
    this.placeAbovePage();
  }

  private stop(): void {
    this.stopWatching?.();
    this.stopWatching = undefined;
    this.cameras?.stop();
    this.cameras = undefined;
    this.source = undefined;
    this.notifications = [];
    this.openCamera = undefined;
  }

  private find(event: Event): PanelNotification | undefined {
    const { id } = (event.currentTarget as HTMLElement).dataset;
    return this.notifications.find((notification) => notification.id === id);
  }

  private dismiss(event: Event): void {
    const notification = this.find(event);
    if (!notification) return;
    this.notifications = this.notifications.filter((other) => other !== notification);
    this.gateway?.dismissNotification(this.room.slug, notification.id);
  }

  private showCamera(event: Event): void {
    this.openCamera = this.find(event)?.camera ?? undefined;
  }

  private closeCamera(): void {
    this.openCamera = undefined;
    if (this.gateway) this.watchCameras(this.gateway);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-notification-center": NotificationCenter;
  }
  interface HTMLElementEventMap {
    announcement: CustomEvent<string>;
  }
}
