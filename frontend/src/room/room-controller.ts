import type { ReactiveController, ReactiveControllerHost } from "lit";
import { type Room, watchedEntityIds } from "#domain";
import { createRoomActions, type HomeAssistantGateway, type Unsubscribe } from "#gateway";
import { createLocalizer } from "#i18n";
import { EntityStore, type RoomActions, type RoomSession } from "#session";

const FAILURE_NOTICE_MS = 4_000;

export type RoomStatus =
  | { readonly kind: "loading" }
  | { readonly kind: "missing" }
  | { readonly kind: "ready"; readonly session: RoomSession };

/** Keeps one room in sync with Home Assistant for as long as its host is on the page. */
export class RoomController implements ReactiveController {
  status: RoomStatus = { kind: "loading" };
  connected = true;
  actionFailed = false;

  readonly #host: ReactiveControllerHost;
  readonly #onRoom: (room: Room) => void;
  #source: { readonly gateway: HomeAssistantGateway; readonly slug: string } | undefined;
  #actions: RoomActions | undefined;
  #subscriptions: Unsubscribe[] = [];
  #entities: { readonly key: string; readonly stop: Unsubscribe } | undefined;
  #store = new EntityStore();
  #failureTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(host: ReactiveControllerHost, onRoom: (room: Room) => void) {
    this.#host = host;
    this.#onRoom = onRoom;
    host.addController(this);
  }

  open(gateway: HomeAssistantGateway, slug: string): void {
    if (this.#source?.gateway === gateway && this.#source.slug === slug) return;
    this.#stop();
    this.#source = { gateway, slug };
    this.#start();
  }

  hostConnected(): void {
    if (this.#subscriptions.length === 0) this.#start();
  }

  hostDisconnected(): void {
    this.#stop();
  }

  #start(): void {
    if (!this.#source) return;
    const { gateway, slug } = this.#source;
    this.status = { kind: "loading" };
    this.#store = new EntityStore();
    this.#actions = createRoomActions(gateway, () => this.#showFailure());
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
    this.#entities?.stop();
    this.#entities = undefined;
    clearTimeout(this.#failureTimer);
    this.actionFailed = false;
  }

  #setRoom(gateway: HomeAssistantGateway, room: Room | null): void {
    if (room && this.#actions) {
      this.status = {
        kind: "ready",
        session: {
          room,
          entities: this.#store,
          actions: this.#actions,
          localize: createLocalizer(room.language),
        },
      };
      this.#watchEntities(gateway, watchedEntityIds(room));
      this.#onRoom(room);
    } else {
      // Keep watching the room itself, it may come back.
      this.status = { kind: "missing" };
      this.#entities?.stop();
      this.#entities = undefined;
      this.#store.replace(new Map());
    }
    this.#host.requestUpdate();
  }

  #watchEntities(gateway: HomeAssistantGateway, entityIds: readonly string[]): void {
    const key = entityIds.join();
    if (this.#entities?.key === key) return;
    this.#entities?.stop();
    const store = this.#store;
    this.#entities = {
      key,
      stop: gateway.watchEntities(entityIds, {
        onSnapshot: (states) => store.replace(states),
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
