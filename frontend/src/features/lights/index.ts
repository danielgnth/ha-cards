import "./lights";

export type { LightTile } from "./light-tile";
export { lightTiles, renderLightTiles } from "./light-tiles";

/** Registers the popup of a light, for others that open it. */
export const loadLightDialog = (): Promise<unknown> => import("./dialog/light-dialog");
