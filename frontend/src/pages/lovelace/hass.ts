import { type Connection, createGateway, type HomeAssistantGateway } from "#shared/gateway";

/** The part of the frontend's `hass` object we rely on. Kept tiny on purpose. */
export interface Hass {
  readonly connection: Connection;
}

const gateways = new WeakMap<Connection, HomeAssistantGateway>();

/**
 * The frontend hands out a new `hass` on every state change of any entity. The
 * connection stays the same, so mapping to it turns that stream into a constant.
 */
export function gatewayFor(hass: Hass): HomeAssistantGateway {
  const existing = gateways.get(hass.connection);
  if (existing) return existing;
  const gateway = createGateway(hass.connection);
  gateways.set(hass.connection, gateway);
  return gateway;
}
