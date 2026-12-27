/** Registers every feature element. */
import "./actions";
import "./cameras";
import "./climate";
import "./clock";
import "./covers";
import "./lights";
import "./notifications";
import "./scenes";
import "./status";
import "./tabs";

export { isCameraOpen } from "./cameras";

/** Registers the plan and the dialogs it can open on demand. */
export async function loadPlan(): Promise<void> {
  await Promise.all([import("./covers/dialog/cover-dialog"), import("./lights/area-plan")]);
}
