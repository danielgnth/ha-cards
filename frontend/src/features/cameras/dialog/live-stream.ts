import type { House } from "#shared/session";

/** Long enough for a camera that has to wake up first. */
const START_TIMEOUT_MS = 10_000;

/**
 * Shows the live video of a camera with WebRTC, as Home Assistant's own player does.
 * Calls `onFailure` once if it does not work, or stops working. Returns how to end it.
 */
export function startLiveStream(
  house: House,
  entityId: string,
  video: HTMLVideoElement,
  onFailure: () => void,
): () => void {
  let isOver = false;
  let peer: RTCPeerConnection | undefined;
  let endOffer: (() => void) | undefined;

  const stop = (): void => {
    isOver = true;
    clearTimeout(timeout);
    endOffer?.();
    peer?.close();
    video.srcObject = null;
  };
  const fail = (): void => {
    if (isOver) return;
    stop();
    onFailure();
  };
  const timeout = setTimeout(fail, START_TIMEOUT_MS);
  video.addEventListener("playing", () => clearTimeout(timeout), { once: true });

  const start = async (): Promise<void> => {
    const { configuration, dataChannel } = await house.streamConfig(entityId);
    if (isOver) return;
    const connection = new RTCPeerConnection(configuration);
    peer = connection;
    // Some cameras need it, although nothing is sent there.
    if (dataChannel) connection.createDataChannel(dataChannel);
    connection.addTransceiver("audio", { direction: "recvonly" });
    connection.addTransceiver("video", { direction: "recvonly" });

    const stream = new MediaStream();
    connection.addEventListener("track", ({ track }) => {
      stream.addTrack(track);
      video.srcObject = stream;
    });
    connection.addEventListener("iceconnectionstatechange", () => {
      if (connection.iceConnectionState === "failed") fail();
    });

    // Either side may find a way before the other one is ready for it.
    let sessionId: string | undefined;
    const ours: RTCIceCandidateInit[] = [];
    const theirs: RTCIceCandidateInit[] = [];
    connection.addEventListener("icecandidate", ({ candidate }) => {
      if (!candidate?.candidate) return;
      if (sessionId) house.sendCandidate(entityId, sessionId, candidate.toJSON());
      else ours.push(candidate.toJSON());
    });
    const accept = (candidate: RTCIceCandidateInit): void => {
      connection.addIceCandidate(candidate).catch(() => undefined);
    };

    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    if (isOver) return;
    endOffer = house.offerStream(entityId, offer.sdp ?? "", (message) => {
      switch (message.type) {
        case "session":
          sessionId = message.session_id;
          for (const candidate of ours.splice(0)) {
            house.sendCandidate(entityId, sessionId, candidate);
          }
          break;
        case "answer":
          connection.setRemoteDescription({ type: "answer", sdp: message.answer }).then(() => {
            for (const candidate of theirs.splice(0)) accept(candidate);
          }, fail);
          break;
        case "candidate":
          if (connection.remoteDescription) accept(message.candidate);
          else theirs.push(message.candidate);
          break;
        case "error":
          fail();
      }
    });
  };
  start().catch(fail);
  return stop;
}
