import { type PairingGateway, pairingGateway } from "#shared/gateway";
import "./pairing";

/** Shows a code in place of the room until the display is logged in. */
export async function showPairing(
  room: HTMLElement,
  slug: string,
  gateway: PairingGateway = pairingGateway,
): Promise<void> {
  const pairing = document.createElement("rp-pairing");
  pairing.slug = slug;
  pairing.gateway = gateway;
  const finished = new Promise<void>((resolve) => {
    pairing.addEventListener("pairing-finished", () => resolve(), { once: true });
  });
  room.replaceWith(pairing);
  await finished;
  pairing.replaceWith(room);
}
