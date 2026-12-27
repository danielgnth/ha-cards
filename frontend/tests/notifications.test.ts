import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Speaker } from "#pages/room";
import type { PanelNotification } from "#shared/domain";
import type { HomeAssistantGateway } from "#shared/gateway";
import { room, session } from "./helpers";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const notification = (overrides: Partial<PanelNotification> = {}): PanelNotification => ({
  id: "a",
  occurrence: overrides.id ?? "a",
  title: null,
  message: "Hello",
  icon: null,
  color: null,
  camera: null,
  audio: null,
  volume: 100,
  ...overrides,
});

describe("notification center", () => {
  const open = async () => {
    let send: (notifications: readonly PanelNotification[]) => void = () => undefined;
    const gateway = {
      watchNotifications: vi.fn((_slug: string, onNotifications: typeof send) => {
        send = onNotifications;
        return () => undefined;
      }),
      watchEntities: vi.fn(() => vi.fn()),
      dismissNotification: vi.fn(),
    };
    const center = document.createElement("rp-notification-center");
    center.gateway = gateway as unknown as HomeAssistantGateway;
    center.room = room();
    const announced: string[] = [];
    center.addEventListener("announcement", ({ detail }) =>
      announced.push(`${detail.url} ${detail.volume}`),
    );
    document.body.append(center);
    await center.updateComplete;
    const receive = async (...notifications: PanelNotification[]) => {
      send(notifications);
      await center.updateComplete;
    };
    const cards = () => [...(center.shadowRoot?.querySelectorAll("rp-notification") ?? [])];
    return { announced, cards, center, gateway, receive };
  };

  test("hides a dismissed one at once, and tells Home Assistant", async () => {
    const { cards, center, gateway, receive } = await open();
    await receive(notification(), notification({ id: "b", title: "Door" }));
    expect(cards()).toHaveLength(2);
    cards()[1]?.dispatchEvent(new CustomEvent("notification-closed"));
    await center.updateComplete;
    expect(cards().map((card) => card.notification.id)).toEqual(["a"]);
    expect(gateway.dismissNotification).toHaveBeenCalledExactlyOnceWith("living_room", "b");
  });

  test("a second ring gets a new card, and anything else keeps the one it has", async () => {
    const { cards, receive } = await open();
    await receive(notification());
    const [first] = cards();
    await receive(notification({ id: "b" }), notification());
    expect(cards()[1]).toBe(first);
    await receive(notification({ occurrence: "again" }));
    expect(cards()).toHaveLength(1);
    expect(cards()[0]).not.toBe(first);
  });

  test("announces each speech once, also after a reconnect", async () => {
    const { announced, receive } = await open();
    const spoken = notification({ audio: "/one.mp3" });
    await receive(spoken);
    await receive(notification({ id: "b", audio: "/two.mp3", volume: 40 }), spoken);
    expect(announced).toEqual(["/one.mp3 100", "/two.mp3 40"]);
    // The same thing again, such as a second ring.
    await receive({ ...spoken, occurrence: "again", audio: "/three.mp3" });
    expect(announced).toHaveLength(3);
  });

  test("receives the camera as long as it is shown, and then nothing", async () => {
    const { center, cards, gateway, receive } = await open();
    const camera = { entity: "camera.door", name: null, icon: null };
    expect(gateway.watchEntities).not.toHaveBeenCalled();
    await receive(notification({ camera }));
    expect(gateway.watchEntities).toHaveBeenLastCalledWith(["camera.door"], expect.anything());
    cards()[0]?.dispatchEvent(new CustomEvent("notification-opened"));
    await center.updateComplete;
    // The notification is over, but somebody still looks at the video.
    await receive();
    expect(gateway.watchEntities).toHaveBeenCalledOnce();
    const popup = center.shadowRoot?.querySelector("rp-camera-popup");
    expect(popup?.camera).toEqual(camera);
    // Another one takes its place, also in what is received.
    const garden = { ...camera, entity: "camera.garden" };
    await receive(notification({ id: "b", camera: garden }));
    cards()[0]?.dispatchEvent(new CustomEvent("notification-opened"));
    await center.updateComplete;
    expect(gateway.watchEntities).toHaveBeenLastCalledWith(["camera.garden"], expect.anything());
    await receive();
    popup?.dispatchEvent(new CustomEvent("closed"));
    await center.updateComplete;
    expect(gateway.watchEntities).toHaveBeenLastCalledWith([], expect.anything());
  });

  test("another camera gets a dialog of its own", async () => {
    const { center, cards, receive } = await open();
    const camera = (entity: string) => ({ entity, name: null, icon: null });
    await receive(
      notification({ camera: camera("camera.a") }),
      notification({ id: "b", camera: camera("camera.b") }),
    );
    const dialog = async (index: number) => {
      cards()[index]?.dispatchEvent(new CustomEvent("notification-opened"));
      await center.updateComplete;
      const popup = center.shadowRoot?.querySelector("rp-camera-popup");
      return vi.waitFor(() => {
        const found = popup?.shadowRoot?.querySelector("rp-camera-dialog");
        if (found?.camera !== cards()[index]?.notification.camera) throw new Error("Not yet");
        return found;
      });
    };
    expect(await dialog(1)).not.toBe(await dialog(0));
  });

  test("does not open a video that somebody watches on the page already", async () => {
    const camera = { entity: "camera.door", name: null, icon: null };
    const page = document.createElement("rp-camera-popup");
    page.session = session({}, {}, {}, { streamConfig: async () => Promise.reject() });
    page.camera = camera;
    document.body.append(page);
    await vi.waitFor(() => {
      const dialog = page.shadowRoot?.querySelector("rp-camera-dialog");
      if (!dialog?.shadowRoot?.querySelector("rp-popup")) throw new Error("Not yet");
    });
    const { cards, center, receive } = await open();
    await receive(notification({ camera }));
    const popup = center.shadowRoot?.querySelector("rp-camera-popup");
    cards()[0]?.dispatchEvent(new CustomEvent("notification-opened"));
    await center.updateComplete;
    expect(popup?.camera).toBeUndefined();

    // Below the video of another one, it comes to the front.
    const garden = { ...camera, entity: "camera.garden" };
    await receive(notification({ id: "b", camera: garden }), notification({ camera }));
    const tap = async (index: number) => {
      cards()[index]?.dispatchEvent(new CustomEvent("notification-opened"));
      await center.updateComplete;
    };
    await tap(0);
    expect(popup?.camera).toEqual(garden);
    await tap(1);
    expect(popup?.camera).toBeUndefined();

    page.remove();
    await receive(notification({ camera }));
    cards()[0]?.dispatchEvent(new CustomEvent("notification-opened"));
    await center.updateComplete;
    expect(popup?.camera).toEqual(camera);
  });

  test("starts over in another room", async () => {
    const { cards, center, gateway, receive } = await open();
    await receive(notification());
    center.room = room({ slug: "garden" });
    await center.updateComplete;
    expect(cards()).toHaveLength(0);
    expect(gateway.watchNotifications.mock.calls.map(([slug]) => slug)).toEqual([
      "living_room",
      "garden",
    ]);
  });
});

describe("speaker", () => {
  let audio: HTMLAudioElement;
  beforeEach(() => {
    vi.stubGlobal(
      "Audio",
      class {
        constructor() {
          audio = document.createElement("audio");
          audio.play = vi.fn(async () => undefined);
          // biome-ignore lint/correctness/noConstructorReturn: stands in for a built-in one
          return audio;
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  test("speaks one after the other", () => {
    const speaker = new Speaker();
    speaker.play({ url: "/one.mp3", volume: 100 });
    speaker.play({ url: "/two.mp3", volume: 40 });
    expect([audio.src, audio.volume]).toEqual([expect.stringContaining("/one.mp3"), 1]);
    audio.dispatchEvent(new Event("ended"));
    expect([audio.src, audio.volume]).toEqual([expect.stringContaining("/two.mp3"), 0.4]);
    audio.dispatchEvent(new Event("error"));
    speaker.play({ url: "/three.mp3", volume: 100 });
    expect(audio.src).toContain("/three.mp3");
  });

  test("goes on if the browser refuses, and is allowed to after a touch", async () => {
    const speaker = new Speaker();
    vi.mocked(audio.play).mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
    speaker.play({ url: "/one.mp3", volume: 100 });
    await Promise.resolve();
    await Promise.resolve();
    window.dispatchEvent(new Event("click"));
    expect(audio.src).toContain("data:audio/wav");
    audio.dispatchEvent(new Event("ended"));
    // The silence was not meant for what follows.
    speaker.play({ url: "/two.mp3", volume: 40 });
    expect([audio.src, audio.volume]).toEqual([expect.stringContaining("/two.mp3"), 0.4]);
  });
});
