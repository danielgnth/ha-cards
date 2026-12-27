/**
 * Injects `<rp-thermostat-schedule>` at the end of Home Assistant's own `ha-more-info-dialog`
 * info view for climate entities controlled by a Better Areas schedule.
 *
 * Home Assistant has no public extension point for more-info dialogs, so this file is the sole
 * documented exception to the `no-frontend-internals` lint rule (see `biome.json`). Every DOM
 * lookup is defensive: if Home Assistant changes its dialog structure, nothing renders and no
 * error is thrown.
 */

import type { ThermostatPauseDetail, ThermostatScheduleBlock } from "#features/thermostat";
import type { ThermostatHoldDetail, ThermostatSchedule } from "#shared/domain";
import "#features/thermostat";

interface HassConnectionLike {
  subscribeMessage<T>(
    callback: (event: T) => void,
    message: Record<string, unknown>,
    options?: { resubscribe?: boolean },
  ): Promise<() => Promise<void> | void>;
  sendMessagePromise<T = unknown>(message: Record<string, unknown>): Promise<T>;
}

interface HomeAssistantLike {
  readonly connection?: HassConnectionLike;
  readonly locale?: { readonly language?: string };
  readonly language?: string;
  readonly config?: { readonly unit_system?: { readonly temperature?: string } };
  readonly user?: { readonly is_admin?: boolean };
}

interface HomeAssistantElement extends HTMLElement {
  readonly hass?: HomeAssistantLike;
}

interface MoreInfoDialogElement extends HTMLElement {
  readonly _entityId?: string | null;
  readonly entityId?: string | null;
  readonly open?: boolean;
  closeDialog?: () => void;
}

const MAX_SHADOW_DEPTH = 12;
const RETRY_DELAYS_MS: readonly number[] = [50, 120, 250, 450, 800];
const AREAS_PATH = "/better-areas";

function deepQuery(
  root: ParentNode | null | undefined,
  selector: string,
  depth = 0,
): Element | null {
  if (!root || depth > MAX_SHADOW_DEPTH) return null;
  const direct = root.querySelector(selector);
  if (direct) return direct;
  for (const child of root.querySelectorAll("*")) {
    if (child.shadowRoot) {
      const found = deepQuery(child.shadowRoot, selector, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function readDialogEntity(dialog: MoreInfoDialogElement): string | null | undefined {
  if ("_entityId" in dialog) {
    const val = dialog._entityId;
    return typeof val === "string" && val ? val : null;
  }
  if ("entityId" in dialog) {
    const val = dialog.entityId;
    return typeof val === "string" && val ? val : null;
  }
  return undefined;
}

function isDialogExplicitlyClosed(dialog: MoreInfoDialogElement): boolean {
  return "open" in dialog && dialog.open === false;
}

function navigateToSchedules(dialog: MoreInfoDialogElement | null): void {
  try {
    if (dialog && typeof dialog.closeDialog === "function") {
      dialog.closeDialog();
    } else if (dialog) {
      dialog.dispatchEvent(new CustomEvent("dialog-closed", { bubbles: true, composed: true }));
    }
    if (window.location.pathname !== AREAS_PATH) {
      window.history.pushState(null, "", `${AREAS_PATH}#schedules`);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }
  } catch {
    // Never let dialog navigation break Home Assistant.
  }
}

export class ThermostatMoreInfoController {
  private targetEntity: string | null = null;
  private subscribedEntity: string | null = null;
  private subscribedConnection: HassConnectionLike | undefined;
  private unsubscribe: (() => void) | undefined;
  private latestSchedule: ThermostatSchedule | null = null;
  private block: ThermostatScheduleBlock | null = null;
  private observedDialog: MoreInfoDialogElement | null = null;
  private mountedInsideContent = false;
  private observedNodes = new Set<Node>();
  private observers: MutationObserver[] = [];
  private retryTimers: number[] = [];
  private subscriptionToken = 0;

  private readonly onDialogClosed = (): void => {
    this.teardown();
  };

  private readonly onMutation = (): void => {
    this.sync();
  };

  private readonly onHold = (event: Event): void => {
    const detail = (event as CustomEvent<ThermostatHoldDetail>).detail;
    const entity = this.subscribedEntity;
    const conn = this.subscribedConnection;
    if (!entity || !conn || !detail) return;
    void conn
      .sendMessagePromise({
        type: "room_panels/areas/thermostat/hold",
        entity_id: entity,
        ...detail,
      })
      .catch(() => undefined);
  };

  private readonly onRelease = (): void => {
    const entity = this.subscribedEntity;
    const conn = this.subscribedConnection;
    if (!entity || !conn) return;
    void conn
      .sendMessagePromise({
        type: "room_panels/areas/thermostat/release",
        entity_id: entity,
      })
      .catch(() => undefined);
  };

  private readonly onPause = (event: Event): void => {
    const detail = (event as CustomEvent<ThermostatPauseDetail>).detail;
    const entity = this.subscribedEntity;
    const conn = this.subscribedConnection;
    if (!entity || !conn || !detail) return;
    void conn
      .sendMessagePromise({
        type: "room_panels/areas/thermostat/pause",
        entity_id: entity,
        is_paused: detail.is_paused,
      })
      .catch(() => undefined);
  };

  private readonly onOpenSchedules = (): void => {
    navigateToSchedules(this.observedDialog);
  };

  handle(entityId: string | null): void {
    try {
      this.targetEntity = entityId;
      this.clearRetries();
      if (!entityId?.startsWith("climate.")) {
        this.teardown();
        return;
      }
      this.sync();
      if (!this.block?.isConnected) {
        this.scheduleRetries();
      }
    } catch {
      this.teardown();
    }
  }

  teardown(): void {
    this.clearRetries();
    this.disconnectObservers();
    this.stopSubscription();
    this.removeBlock();
    this.targetEntity = null;
    this.latestSchedule = null;
  }

  private scheduleRetries(): void {
    for (const delay of RETRY_DELAYS_MS) {
      const id = window.setTimeout(() => {
        if (this.block?.isConnected && this.observedDialog) {
          this.clearRetries();
          return;
        }
        this.sync();
      }, delay);
      this.retryTimers.push(id);
    }
  }

  private clearRetries(): void {
    for (const id of this.retryTimers) window.clearTimeout(id);
    this.retryTimers = [];
  }

  private sync(): void {
    try {
      const env = this.findOpenClimateDialog();
      if (!env) return;
      this.observeDialog(env.ha, env.dialog);
      this.ensureSubscription(env.connection, env.entity);

      const target = findInfoMountTarget(env.dialog.shadowRoot);
      if (!target) {
        // User may be viewing the History or Settings tab; keep subscription while dialog is open.
        this.removeBlock();
        return;
      }

      this.observeNode(target.observeRoot);
      this.mountInto(target.host, target.afterElement, target.insideContent, env.hass);
      this.clearRetries();
    } catch {
      // Defensive: never throw into Home Assistant's frontend.
    }
  }

  private findOpenClimateDialog():
    | {
        readonly ha: HomeAssistantElement;
        readonly hass: HomeAssistantLike;
        readonly connection: HassConnectionLike;
        readonly dialog: MoreInfoDialogElement;
        readonly entity: string;
      }
    | undefined {
    const ha = document.querySelector("home-assistant") as HomeAssistantElement | null;
    const hass = ha?.hass;
    const dialog = ha?.shadowRoot?.querySelector(
      "ha-more-info-dialog",
    ) as MoreInfoDialogElement | null;
    if (!ha || !hass?.connection || !dialog) {
      if (this.observedDialog) this.teardown();
      return undefined;
    }
    if (isDialogExplicitlyClosed(dialog)) {
      this.teardown();
      return undefined;
    }
    const dialogEntity = readDialogEntity(dialog);
    const entity = dialogEntity !== undefined ? dialogEntity : this.targetEntity;
    if (!entity?.startsWith("climate.")) {
      this.teardown();
      return undefined;
    }
    return { ha, hass, connection: hass.connection, dialog, entity };
  }

  private observeDialog(ha: HomeAssistantElement, dialog: MoreInfoDialogElement): void {
    if (this.observedDialog === dialog) return;
    this.disconnectObservers();
    this.observedDialog = dialog;
    dialog.addEventListener("dialog-closed", this.onDialogClosed);
    dialog.addEventListener("closed", this.onDialogClosed);
    this.observeNode(ha.shadowRoot);
    this.observeNode(dialog.shadowRoot);
    this.observeAttributes(dialog);
  }

  private observeNode(node: Node | null | undefined): void {
    if (!node || this.observedNodes.has(node)) return;
    this.observedNodes.add(node);
    const observer = new MutationObserver(this.onMutation);
    observer.observe(node, { childList: true, subtree: true });
    this.observers.push(observer);
  }

  private observeAttributes(dialog: MoreInfoDialogElement): void {
    const observer = new MutationObserver(this.onMutation);
    observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
    this.observers.push(observer);
  }

  private disconnectObservers(): void {
    if (this.observedDialog) {
      this.observedDialog.removeEventListener("dialog-closed", this.onDialogClosed);
      this.observedDialog.removeEventListener("closed", this.onDialogClosed);
      this.observedDialog = null;
    }
    for (const observer of this.observers) observer.disconnect();
    this.observers = [];
    this.observedNodes.clear();
  }

  private ensureSubscription(connection: HassConnectionLike, entityId: string): void {
    if (this.subscribedEntity === entityId && this.subscribedConnection === connection) return;
    this.stopSubscription();
    this.subscribedEntity = entityId;
    this.subscribedConnection = connection;
    this.latestSchedule = null;
    if (this.block) this.block.schedule = null;

    const token = ++this.subscriptionToken;
    const promise = connection.subscribeMessage<ThermostatSchedule | null>(
      (schedule) => {
        if (token !== this.subscriptionToken) return;
        this.latestSchedule = schedule ?? null;
        if (this.block) {
          this.block.schedule = this.latestSchedule;
          this.syncBlockSpacing();
        }
      },
      { type: "room_panels/areas/thermostat/subscribe", entity_id: entityId },
      { resubscribe: true },
    );
    let stopped = false;
    let unsub: (() => Promise<void> | void) | undefined;
    promise
      .then((fn) => {
        if (stopped || token !== this.subscriptionToken) {
          void Promise.resolve(fn()).catch(() => undefined);
          return;
        }
        unsub = fn;
      })
      .catch(() => {
        if (token !== this.subscriptionToken) return;
        this.latestSchedule = null;
        if (this.block) this.block.schedule = null;
      });
    this.unsubscribe = () => {
      stopped = true;
      if (unsub) {
        const fn = unsub;
        unsub = undefined;
        void Promise.resolve(fn()).catch(() => undefined);
      }
    };
  }

  private stopSubscription(): void {
    this.subscriptionToken++;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.subscribedEntity = null;
    this.subscribedConnection = undefined;
  }

  private mountInto(
    host: Node,
    afterElement: Element | null,
    insideContent: boolean,
    hass: HomeAssistantLike,
  ): void {
    let el = (host as ParentNode).querySelector<ThermostatScheduleBlock>("rp-thermostat-schedule");
    if (!el) {
      if (this.block && this.block.parentNode !== host) {
        this.removeBlock();
      }
      el = document.createElement("rp-thermostat-schedule");
      el.addEventListener("hold", this.onHold);
      el.addEventListener("release", this.onRelease);
      el.addEventListener("pause", this.onPause);
      el.addEventListener("open-schedules", this.onOpenSchedules);
      if (afterElement) afterElement.after(el);
      else host.appendChild(el);
    } else if (needsRepositionAfterContent(host, el, afterElement)) {
      if (afterElement) afterElement.after(el);
      else host.appendChild(el);
    }
    this.mountedInsideContent = insideContent;
    this.block = el;
    el.language = hass.locale?.language ?? hass.language ?? document.documentElement.lang ?? "en";
    el.temperatureUnit = hass.config?.unit_system?.temperature ?? "°C";
    el.canOpenSchedules = Boolean(hass.user?.is_admin);
    el.variant = "full";
    el.schedule = this.latestSchedule;
    this.syncBlockSpacing();
  }

  private syncBlockSpacing(): void {
    if (!this.block) return;
    this.block.style.marginTop = this.mountedInsideContent && this.latestSchedule ? "16px" : "";
  }

  private removeBlock(): void {
    if (!this.block) return;
    this.block.removeEventListener("hold", this.onHold);
    this.block.removeEventListener("release", this.onRelease);
    this.block.removeEventListener("pause", this.onPause);
    this.block.removeEventListener("open-schedules", this.onOpenSchedules);
    this.block.remove();
    this.block = null;
  }
}

const controller = new ThermostatMoreInfoController();

function needsRepositionAfterContent(
  host: Node,
  el: Element,
  afterElement: Element | null,
): boolean {
  const anchor = afterElement ?? (host as ParentNode).querySelector("more-info-content");
  if (!anchor) return false;
  return (anchor.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) === 0;
}

function findInfoMountTarget(shadowRoot: ShadowRoot | null):
  | {
      readonly host: Node;
      readonly afterElement: Element | null;
      readonly observeRoot: ShadowRoot | null;
      readonly insideContent: boolean;
    }
  | undefined {
  const info = deepQuery(shadowRoot, "ha-more-info-info");
  if (info) {
    const root = info.shadowRoot;
    const inner = root?.querySelector(".content") ?? root?.querySelector(".container");
    return {
      host: inner ?? root ?? info,
      afterElement: null,
      observeRoot: root,
      insideContent: Boolean(inner),
    };
  }
  const content = deepQuery(shadowRoot, "more-info-content");
  if (content?.parentNode) {
    return {
      host: content.parentNode,
      afterElement: content,
      observeRoot: null,
      insideContent: false,
    };
  }
  return undefined;
}

export function handleMoreInfo(entityId: string | null): void {
  controller.handle(entityId);
}
