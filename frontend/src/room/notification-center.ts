import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import type { PanelNotification, Room, RoomEntity } from "#domain";
import { isCameraOpen } from "#features";
import { createRoomActions, type HomeAssistantGateway, type Unsubscribe } from "#gateway";
import { localizerFor } from "#i18n";
import { EntityStore, type RoomSession } from "#session";
import { isModalOpen } from "#ui";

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
  /** Occurrences of what Home Assistant sent last, also after a reconnect. */
  private known: ReadonlySet<string> = new Set();
  private hasArrival = false;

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
        localize: localizerFor(room.language),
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
    if (this.notifications.length === 0) this.dialog?.close();
    else if (this.hasArrival && isModalOpen()) this.placeAbovePopup();
    else if (!this.dialog.open) this.placeAbovePage();
    this.hasArrival = false;
  }

  protected override render(): TemplateResult | typeof nothing {
    if (!this.session) return nothing;
    return html`
      <dialog tabindex="-1" @click=${this.pressBackdrop} @cancel=${this.cancel}>
        ${repeat(
          this.notifications,
          // A new card for a second ring, so that it arrives visibly and with a new picture.
          ({ occurrence }) => occurrence,
          (notification) => this.renderNotification(notification),
        )}
      </dialog>
      <rp-camera-popup
        .session=${this.session}
        .camera=${this.openCamera}
        @closed=${this.closeCamera}
      ></rp-camera-popup>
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
    const arrivals = notifications.filter(({ occurrence }) => !this.known.has(occurrence));
    this.known = new Set(notifications.map(({ occurrence }) => occurrence));
    this.hasArrival ||= arrivals.length > 0;
    for (const { audio } of arrivals) {
      if (!audio) continue;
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
    const camera = this.find(event)?.camera;
    if (!camera) return;
    // Below the video, which may run already, also if somebody opened it on the page.
    this.placeAbovePage();
    if (!isCameraOpen(camera.entity)) this.openCamera = camera;
    // Another one from here would cover it.
    else if (this.openCamera?.entity !== camera.entity) this.closeCamera();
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
