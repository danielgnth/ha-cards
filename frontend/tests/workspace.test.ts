import { describe, expect, test, vi } from "vitest";
import type { EditorGateway } from "../src/pages/editor/editor-gateway";
import type { EditorSnapshot, RoomDraft, SavedRoom } from "../src/pages/editor/protocol.generated";
import type { Defaults } from "../src/pages/editor/shared-config";
import { GLOBAL_KEY, NEW_ROOM_KEY, Workspace } from "../src/pages/editor/workspace";

const room = (slug: string | null, name: string, config = {}): RoomDraft => ({
  slug,
  name,
  config,
});

/** Answers only when told to. */
function later<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function open(overrides: Partial<EditorGateway> = {}) {
  const stored = [room("bath", "Bath"), room("garden", "Garden")];
  const snapshot = (): EditorSnapshot => ({
    sources: { areas: [], plans: [] },
    screens: [],
    rooms: [...stored],
    defaults: { clock: false },
  });
  const gateway = { load: async () => snapshot(), ...overrides };
  const workspace = new Workspace(gateway as unknown as EditorGateway, () => undefined);
  await workspace.load();
  return { snapshot, stored, workspace };
}

describe("saving", () => {
  test("keeps what was typed meanwhile", async () => {
    const saving = later<SavedRoom>();
    const { snapshot, workspace } = await open({ save: () => saving.promise });
    void workspace.change(room("bath", "Bathroom"));
    const saved = workspace.save();
    void workspace.change(room("bath", "Bathroom 2"));
    saving.resolve({ ...snapshot(), slug: "bath" });
    expect(await saved).toBe(true);
    expect(workspace.draft.name).toBe("Bathroom 2");
    expect(workspace.isChanged("bath")).toBe(true);
  });

  test("a new room keeps it under its slug", async () => {
    const saving = later<SavedRoom>();
    const { snapshot, stored, workspace } = await open({ save: () => saving.promise });
    workspace.select(NEW_ROOM_KEY);
    void workspace.change(room(null, "Hall"));
    const saved = workspace.save();
    void workspace.change(room(null, "Hallway"));
    stored.push(room("hall", "Hall"));
    saving.resolve({ ...snapshot(), slug: "hall" });
    await saved;
    expect(workspace.selected).toBe("hall");
    expect(workspace.draft).toEqual(room("hall", "Hallway"));
    expect(workspace.isChanged(NEW_ROOM_KEY)).toBe(false);
  });

  test("does not go back to a room that was left", async () => {
    const saving = later<SavedRoom>();
    const { snapshot, workspace } = await open({ save: () => saving.promise });
    void workspace.change(room("bath", "Bathroom"));
    const saved = workspace.save();
    workspace.select("garden");
    saving.resolve({ ...snapshot(), slug: "bath" });
    expect(await saved).toBe(false);
    expect(workspace.selected).toBe("garden");
    expect(workspace.hasChanges).toBe(false);
  });

  test("the global settings keep newer changes as well", async () => {
    const saving = later<EditorSnapshot>();
    const { snapshot, workspace } = await open({ saveDefaults: () => saving.promise });
    workspace.select(GLOBAL_KEY);
    workspace.changeDefaults({ clock: true } as Defaults);
    const saved = workspace.save();
    const newer = { clock: true, tab_names: false } as Defaults;
    workspace.changeDefaults(newer);
    saving.resolve(snapshot());
    await saved;
    expect(workspace.defaults).toBe(newer);
    expect(workspace.isChanged(GLOBAL_KEY)).toBe(true);
  });
});

test("a second click on save does nothing", async () => {
  const saving = later<SavedRoom>();
  const save = vi.fn(() => saving.promise);
  const { snapshot, workspace } = await open({ save });
  workspace.select(NEW_ROOM_KEY);
  void workspace.change(room(null, "Hall"));
  const both = [workspace.save(), workspace.save()];
  expect(workspace.isBusy(NEW_ROOM_KEY)).toBe(true);
  saving.resolve({ ...snapshot(), slug: "hall" });
  expect(await Promise.all(both)).toEqual([true, false]);
  expect(save).toHaveBeenCalledOnce();
  expect(workspace.isBusy(NEW_ROOM_KEY)).toBe(false);
});

test("a refused save can be tried again", async () => {
  const stored = {
    sources: { areas: [], plans: [] },
    screens: [],
    rooms: [room("bath", "Garden")],
    defaults: {},
    slug: "bath",
  };
  const save = vi.fn().mockRejectedValueOnce({ code: "name_taken" }).mockResolvedValue(stored);
  const { workspace } = await open({ save });
  void workspace.change(room("bath", "Garden"));
  await expect(workspace.save()).rejects.toEqual({ code: "name_taken" });
  expect(workspace.isChanged("bath")).toBe(true);
  expect(await workspace.save()).toBe(true);
});

test("two rooms can be saved at a time", async () => {
  const answers = [later<SavedRoom>(), later<SavedRoom>()];
  let asked = 0;
  const save = () => (answers[asked++] as (typeof answers)[number]).promise;
  const { snapshot, workspace } = await open({ save });
  void workspace.change(room("bath", "Bathroom"));
  const first = workspace.save();
  workspace.select("garden");
  void workspace.change(room("garden", "Yard"));
  const second = workspace.save();
  const { defaults } = snapshot();
  answers[0]?.resolve({
    sources: { areas: [], plans: [] },
    screens: [],
    rooms: [room("bath", "Bathroom")],
    defaults,
    slug: "bath",
  });
  await first;
  expect([workspace.isChanged("bath"), workspace.isChanged("garden")]).toEqual([false, true]);
  const both = [room("bath", "Bathroom"), room("garden", "Yard")];
  answers[1]?.resolve({
    sources: { areas: [], plans: [] },
    screens: [],
    rooms: both,
    defaults,
    slug: "garden",
  });
  await second;
  expect(workspace.saved).toEqual(both);
  expect(workspace.hasChanges).toBe(false);
});

test("only the area that is chosen last fills in a new room", async () => {
  const answers = new Map([
    ["office", later()],
    ["kitchen", later()],
  ]);
  const suggest = (area: string) => answers.get(area)?.promise;
  const { workspace } = await open({ suggest } as unknown as Partial<EditorGateway>);
  workspace.select(NEW_ROOM_KEY);
  const first = workspace.change(room(null, "", { area: "office" }));
  const second = workspace.change(room(null, "", { area: "kitchen" }));
  // Even if it is no longer open, and the first one answers last.
  workspace.select("garden");
  answers.get("kitchen")?.resolve({
    name: "Kitchen",
    config: { sections: [{ id: "s", column: "left", kind: "scenes", areas: ["kitchen"] }] },
  });
  answers.get("office")?.resolve({ name: "Office", config: { sections: [] } });
  await Promise.all([first, second]);
  const { name, config } = workspace.draftOf(NEW_ROOM_KEY);
  expect([name, config.sections?.[0]?.areas]).toEqual(["Kitchen", ["kitchen"]]);
  expect(workspace.isChanged("garden")).toBe(false);
});

test("a deleted room is only left if it is still open", async () => {
  const removing = later<EditorSnapshot>();
  const { snapshot, stored, workspace } = await open({ remove: () => removing.promise });
  const removed = workspace.remove("bath");
  workspace.select("garden");
  stored.shift();
  removing.resolve(snapshot());
  await removed;
  expect(workspace.selected).toBe("garden");
});
