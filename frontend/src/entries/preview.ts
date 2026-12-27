/** The page in the frame of the editor. The editor gives it a connection. */
import "#pages/room";

/** A frame that is removed takes its page along, but that never ends what it subscribed to. */
window.addEventListener("pagehide", ({ persisted }) => {
  if (!persisted) document.querySelector("rp-room")?.remove();
});
