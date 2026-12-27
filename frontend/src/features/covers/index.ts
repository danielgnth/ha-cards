import "./covers";

/** Registers the popup of a shutter, for others that open it. */
export const loadCoverDialog = (): Promise<unknown> => import("./dialog/cover-dialog");
