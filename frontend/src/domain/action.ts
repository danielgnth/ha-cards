const TOGGLES: ReadonlySet<string> = new Set(["fan", "input_boolean", "light", "switch"]);

/** Whether an entity is on or off, and not just something to run. */
export const isToggle = (entityId: string): boolean => TOGGLES.has(entityId.split(".")[0] ?? "");
