/** Registers what a room can show. */
import "#features/actions";
import "#features/cameras";
import "#features/climate";
import "#features/clock";
import "#features/covers";
import "#features/lights";
import "#features/notifications";
import "#features/scenes";
import "#features/status";
import "#features/tabs";

import { loadCoverDialog } from "#features/covers";

/** Registers the plan and the dialogs it can open on demand. */
export async function loadPlan(): Promise<void> {
  await Promise.all([import("#features/area-plan"), loadCoverDialog()]);
}
