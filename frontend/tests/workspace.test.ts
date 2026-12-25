import { describe, expect, test, vi } from "vitest";
import type { EditorGateway } from "../src/editor/editor-gateway";
import type { RoomDraft } from "../src/editor/protocol.generated";
import type { Defaults } from "../src/editor/shared-config";
import { GLOBAL_KEY, NEW_ROOM_KEY, Workspace } from "../src/editor/workspace";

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
  const gateway = {
    list: vi.fn(async () => stored),
    defaults: vi.fn(async () => ({ clock: false }) as unknown as Defaults),
    ...overrides,
  };
  const workspace = new Workspace(gateway as unknown as EditorGateway, () => undefined);
  await workspace.load();
  return { stored, workspace };
}

describe("saving", () => {
  test("keeps what was typed meanwhile", async () => {
    const saving = later<string>();
    const { workspace } = await open({ save: () => saving.promise });
    void workspace.change(room("bath", "Bathroom"));
    const saved = workspace.save();
    void workspace.change(room("bath", "Bathroom 2"));
    saving.resolve("bath");
    expect(await saved).toBe(true);
    expect(workspace.draft.name).toBe("Bathroom 2");
    expect(workspace.isChanged("bath")).toBe(true);
  });

  test("a new room keeps it under its slug", async () => {
    const saving = later<string>();
    const { stored, workspace } = await open({ save: () => saving.promise });
    workspace.select(NEW_ROOM_KEY);
    void workspace.change(room(null, "Hall"));
    const saved = workspace.save();
    void workspace.change(room(null, "Hallway"));
    stored.push(room("hall", "Hall"));
    saving.resolve("hall");
    await saved;
    expect(workspace.selected).toBe("hall");
    expect(workspace.draft).toEqual(room("hall", "Hallway"));
    expect(workspace.isChanged(NEW_ROOM_KEY)).toBe(false);
  });

  test("does not go back to a room that was left", async () => {
    const saving = later<string>();
    const { workspace } = await open({ save: () => saving.promise });
    void workspace.change(room("bath", "Bathroom"));
    const saved = workspace.save();
    workspace.select("garden");
    saving.resolve("bath");
    expect(await saved).toBe(false);
    expect(workspace.selected).toBe("garden");
    expect(workspace.hasChanges).toBe(false);
  });

  test("the global settings keep newer changes as well", async () => {
    const saving = later<void>();
    const { workspace } = await open({ saveDefaults: () => saving.promise });
    workspace.select(GLOBAL_KEY);
    workspace.changeDefaults({ clock: true } as Defaults);
    const saved = workspace.save();
    const newer = { clock: true, tab_names: false } as Defaults;
    workspace.changeDefaults(newer);
    saving.resolve();
    await saved;
    expect(workspace.defaults).toBe(newer);
    expect(workspace.isChanged(GLOBAL_KEY)).toBe(true);
  });
});

test("a second click on save does nothing", async () => {
  const saving = later<string>();
  const save = vi.fn(() => saving.promise);
  const { workspace } = await open({ save });
  workspace.select(NEW_ROOM_KEY);
  void workspace.change(room(null, "Hall"));
  const both = [workspace.save(), workspace.save()];
  expect(workspace.isBusy(NEW_ROOM_KEY)).toBe(true);
  saving.resolve("hall");
  expect(await Promise.all(both)).toEqual([true, false]);
  expect(save).toHaveBeenCalledOnce();
  expect(workspace.isBusy(NEW_ROOM_KEY)).toBe(false);
});

test("a refused save can be tried again", async () => {
  const save = vi.fn().mockRejectedValueOnce({ code: "name_taken" }).mockResolvedValue("bath");
  const { workspace } = await open({ save });
  void workspace.change(room("bath", "Garden"));
  await expect(workspace.save()).rejects.toEqual({ code: "name_taken" });
  expect(workspace.isChanged("bath")).toBe(true);
  expect(await workspace.save()).toBe(true);
});

test("an answer from before does not replace a newer one", async () => {
  const [before, after] = [later<readonly RoomDraft[]>(), later<readonly RoomDraft[]>()];
  const list = vi.fn().mockResolvedValueOnce([]).mockReturnValueOnce(before.promise);
  list.mockReturnValueOnce(after.promise);
  const { workspace } = await open({ list, remove: async () => undefined });
  const removals = [workspace.remove("a"), workspace.remove("b")];
  await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(3));
  after.resolve([]);
  before.resolve([room("b", "Deleted meanwhile")]);
  await Promise.all(removals);
  expect(workspace.saved).toEqual([]);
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
  answers.get("kitchen")?.resolve({ name: "Kitchen", config: { scenes: [{ entity: "scene.k" }] } });
  answers.get("office")?.resolve({ name: "Office", config: { scenes: [{ entity: "scene.o" }] } });
  await Promise.all([first, second]);
  const { name, config } = workspace.draftOf(NEW_ROOM_KEY);
  expect([name, config.scenes]).toEqual(["Kitchen", [{ entity: "scene.k" }]]);
  expect(workspace.isChanged("garden")).toBe(false);
});

test("a deleted room is only left if it is still open", async () => {
  const removing = later<void>();
  const { stored, workspace } = await open({ remove: () => removing.promise });
  const removed = workspace.remove("bath");
  workspace.select("garden");
  stored.shift();
  removing.resolve();
  await removed;
  expect(workspace.selected).toBe("garden");
});
