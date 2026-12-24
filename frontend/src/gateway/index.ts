export type { Connection } from "home-assistant-js-websocket";
export { createGateway, type HomeAssistantGateway, type RoomSummary } from "./gateway";
export { type PairingGateway, type PairingRequest, pairingGateway } from "./pairing";
export { createRoomActions } from "./room-actions";
export { connectStandalone } from "./standalone";
export type { Unsubscribe } from "./subscription";
