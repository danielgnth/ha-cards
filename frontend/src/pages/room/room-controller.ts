import type { ReactiveController, ReactiveControllerHost } from "lit";
import { type Room, roomFor, watchedEntityIds } from "#shared/domain";
import { createRoomActions, type HomeAssistantGateway, type Unsubscribe } from "#shared/gateway";
import { localizerFor } from "#shared/i18n";
import { EntityStore, type RoomActions, type RoomSession } from "#shared/session";

const FAILURE_NOTICE_MS = 4_000;
/** How long the page may stay as it is while another room, or its states, arrive. */
const PATIENCE_MS = 1_000;

export type RoomStatus =
  | { readonly kind: "loading" }
  | { readonly kind: "missing" }
  | { readonly kind: "ready"; readonly session: RoomSession };

/**
 * Keeps one room in sync with Home Assistant for as long as its host is on the page.
 *
 * A room is shown once its states are there, and the one before stays until then.
 * Otherwise the page would jump: it goes blank, and grows as states arrive.
 */
export class RoomController implements ReactiveController {
  status: RoomStatus = { kind: "loading" };
  connected = true;
  actionFailed = false;

  readonly #host: ReactiveControllerHost;
  readonly #onRoom: (room: Room) => void;
  #source: { readonly gateway: HomeAssistantGateway; readonly slug: string } | undefined;
  #language: string | undefined;
  /** As it arrived, with what only displays of another width show. */
  #received: Room | null = null;
  #isWide = true;
  #actions: RoomActions | undefined;
  #subscriptions: Unsubscribe[] = [];
  #entities: { readonly key: string; readonly stop: Unsubscribe } | undefined;
  #store = new EntityStore();
  /** Waits for its states. */
  #pending: RoomSession | undefined;
  #patience: ReturnType<typeof setTimeout> | undefined;
  #failureTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(host: ReactiveControllerHost, onRoom: (room: Room) => void) {
    this.#host = host;
    this.#onRoom = onRoom;
    host.addController(this);
  }

  /** Whether another room is about to replace the one on display. */
  get isLeaving(): boolean {
    return this.status.kind === "ready" && this.status.session.entities !== this.#store;
  }

  /** Without a `language`, the one of the room is used. */
  open(gateway: HomeAssistantGateway, slug: string, language?: string): void {
    const isTranslated = language !== this.#language;
    this.#language = language;
    if (this.#source?.gateway === gateway && this.#source.slug === slug) {
      // It was taken out of the page and put back.
      if (this.#subscriptions.length === 0) this.#start();
      if (isTranslated) {
        const translate = (session: RoomSession): RoomSession => ({
          ...session,
          localize: localizerFor(language ?? session.room.language),
        });
        // Each with its own states, as those of another room may be on their way.
        if (this.#pending) this.#pending = translate(this.#pending);
        if (this.status.kind === "ready") {
          this.status = { kind: "ready", session: translate(this.status.session) };
        }
      }
      return;
    }
    this.#stop();
    // What is shown would no longer react.
    if (this.#source?.gateway !== gateway) this.status = { kind: "loading" };
    this.#source = { gateway, slug };
    this.#start();
  }

  /** Says whether there is space for two columns. */
  fit(isWide: boolean): void {
    if (isWide === this.#isWide) return;
    this.#isWide = isWide;
    const received = this.#received;
    if (this.#source && received?.sections.some(({ only }) => only))
      this.#setRoom(this.#source.gateway, received);
  }

  /** Until there is a room again. */
  close(): void {
    if (!this.#source) return;
    this.#stop();
    this.#source = undefined;
    this.status = { kind: "loading" };
  }

  hostDisconnected(): void {
    this.#stop();
  }

  #start(): void {
    if (!this.#source) return;
    const { gateway, slug } = this.#source;
    if (this.status.kind !== "ready") this.status = { kind: "loading" };
    this.#store = new EntityStore();
    this.#waitForRoom();
    const actions = createRoomActions(gateway, () => {
      // Not on the page that somebody went to meanwhile.
      if (actions === this.#actions) this.#showFailure();
    });
    this.#actions = actions;
    this.#subscriptions = [
      gateway.watchConnection((connected) => {
        this.connected = connected;
        this.#host.requestUpdate();
      }),
      gateway.watchRoom(slug, (room) => this.#setRoom(gateway, room)),
    ];
  }

  #stop(): void {
    for (const unsubscribe of this.#subscriptions) unsubscribe();
    this.#subscriptions = [];
    this.#received = null;
    this.#entities?.stop();
    this.#entities = undefined;
    this.#pending = undefined;
    this.#actions = undefined;
    clearTimeout(this.#patience);
    clearTimeout(this.#failureTimer);
    this.actionFailed = false;
  }

  #setRoom(gateway: HomeAssistantGateway, received: Room | null): void {
    this.#received = received;
    const room = received && roomFor(received, this.#isWide);
    if (room && this.#actions) {
      this.#pending = this.#createSession(room, this.#actions);
      const ids = watchedEntityIds(room);
      if (
        this.status.kind === "ready" &&
        this.status.session.entities === this.#store &&
        this.#entities?.key === ids.join()
      ) {
        this.#show();
      } else {
        this.#waitForRoom();
      }
      this.#watchEntities(gateway, ids);
    } else {
      // Keep watching the room itself, it may come back.
      this.#pending = undefined;
      clearTimeout(this.#patience);
      this.status = { kind: "missing" };
      this.#entities?.stop();
      this.#entities = undefined;
      this.#store.replace(new Map());
    }
    this.#host.requestUpdate();
  }

  #createSession(room: Room, actions: RoomActions): RoomSession {
    const localize = localizerFor(this.#language ?? room.language);
    // The source is set before anything that needs a session.
    const house = this.#source?.gateway as HomeAssistantGateway;
    return { room, entities: this.#store, actions, house, localize };
  }

  #show(): void {
    if (!this.#pending) return;
    this.status = { kind: "ready", session: this.#pending };
    this.#pending = undefined;
    clearTimeout(this.#patience);
    this.#onRoom(this.status.session.room);
    this.#host.requestUpdate();
  }

  #waitForRoom(): void {
    clearTimeout(this.#patience);
    this.#patience = setTimeout(() => {
      if (this.#pending) {
        this.#show();
      } else {
        this.status = { kind: "loading" };
        this.#host.requestUpdate();
      }
    }, PATIENCE_MS);
  }

  #watchEntities(gateway: HomeAssistantGateway, entityIds: readonly string[]): void {
    const key = entityIds.join();
    if (this.#entities?.key === key) return;
    this.#entities?.stop();
    const store = this.#store;
    this.#entities = {
      key,
      stop: gateway.watchEntities(entityIds, {
        onSnapshot: (states) => {
          store.replace(states);
          if (store === this.#store) this.#show();
        },
        onChanges: (changes) => store.apply(changes),
      }),
    };
  }

  #showFailure(): void {
    this.actionFailed = true;
    clearTimeout(this.#failureTimer);
    this.#failureTimer = setTimeout(() => {
      this.actionFailed = false;
      this.#host.requestUpdate();
    }, FAILURE_NOTICE_MS);
    this.#host.requestUpdate();
  }
}
