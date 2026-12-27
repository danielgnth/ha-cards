import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { House, StreamMessage } from "#shared/session";
import { startLiveStream } from "../src/features/cameras/dialog/live-stream";

/** The parts of a WebRTC connection that matter here. */
class FakePeer extends EventTarget {
  static last: FakePeer;
  iceConnectionState = "new";
  remoteDescription: unknown = null;
  readonly candidates: unknown[] = [];
  readonly createDataChannel = vi.fn();
  readonly addTransceiver = vi.fn();
  readonly close = vi.fn();
  constructor() {
    super();
    FakePeer.last = this;
  }
  createOffer = async () => ({ type: "offer", sdp: "offer" });
  setLocalDescription = async () => undefined;
  setRemoteDescription = async (description: unknown) => {
    this.remoteDescription = description;
  };
  addIceCandidate = async (candidate: unknown) => {
    this.candidates.push(candidate);
  };
  findCandidate(candidate: string): void {
    const event = Object.assign(new Event("icecandidate"), {
      candidate: { candidate, toJSON: () => ({ candidate }) },
    });
    this.dispatchEvent(event);
  }
}

let send: (message: StreamMessage) => void;
const end = vi.fn();
const house = {
  streamConfig: vi.fn(async () => ({ configuration: {}, dataChannel: "data" })),
  offerStream: vi.fn((_id: string, _offer: string, onMessage: typeof send) => {
    send = onMessage;
    return end;
  }),
  sendCandidate: vi.fn(),
};
const start = async () => {
  const video = document.createElement("video");
  const onFailure = vi.fn();
  const stop = startLiveStream(house as unknown as House, "camera.a", video, onFailure);
  await vi.advanceTimersByTimeAsync(0);
  return { video, onFailure, stop };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal("RTCPeerConnection", FakePeer);
  vi.stubGlobal("MediaStream", class {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("exchanges what both sides find, in the right order", async () => {
  const { onFailure, stop, video } = await start();
  const peer = FakePeer.last;
  expect(house.offerStream).toHaveBeenCalledWith("camera.a", "offer", expect.any(Function));
  peer.findCandidate("early");
  expect(house.sendCandidate).not.toHaveBeenCalled();
  send({ type: "session", session_id: "s" });
  peer.findCandidate("late");
  expect(house.sendCandidate.mock.calls).toEqual([
    ["camera.a", "s", { candidate: "early" }],
    ["camera.a", "s", { candidate: "late" }],
  ]);
  send({ type: "candidate", candidate: { candidate: "one" } });
  expect(peer.candidates).toEqual([]);
  send({ type: "answer", answer: "answer" });
  await vi.advanceTimersByTimeAsync(0);
  send({ type: "candidate", candidate: { candidate: "two" } });
  expect(peer.candidates).toEqual([{ candidate: "one" }, { candidate: "two" }]);

  video.dispatchEvent(new Event("playing"));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(onFailure).not.toHaveBeenCalled();
  stop();
  expect(peer.close).toHaveBeenCalledOnce();
  expect(end).toHaveBeenCalledOnce();
});

test("gives up when the camera refuses, says nothing, or cannot do that", async () => {
  const refused = await start();
  send({ type: "error", message: "no" });
  expect(refused.onFailure).toHaveBeenCalledOnce();

  const silent = await start();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(silent.onFailure).toHaveBeenCalledOnce();

  house.streamConfig.mockRejectedValueOnce(new Error("Not supported"));
  const { onFailure } = await start();
  expect(onFailure).toHaveBeenCalledOnce();
});
