import { describe, expect, test, vi } from "vitest";
import {
  addAreaGroup,
  addLightToPlan,
  addOpeningToPlan,
  addPlan,
  addRoomToPlan,
  applyDraftHouse,
  type HouseGateway,
  HouseStore,
  moveLightArea,
  placeOpeningOnPlan,
  removeOpening,
  removePlan,
  removeRoomFromPlan,
  renamePlan,
  togglePlugin,
  updateRoomInPlan,
} from "#areas";
import type { House, HouseSnapshot } from "#domain";

function sampleHouse(): House {
  return {
    plugins: ["lights", "heating", "openings", "presence", "alarm"],
    areas: {
      living: { lights: [{ entity: "light.living" }], heating: { climate: "climate.living" } },
      kitchen: {},
    },
    groups: [],
    openings: [
      {
        id: "w1",
        kind: "window",
        area: "living",
        name: "Living window",
        place: { room: "r_living", side: "top", at: 4, width: 2 },
      },
    ],
    plans: [
      {
        id: "ground",
        name: "Ground floor",
        floor: "ground",
        rooms: [
          { id: "r_living", area: "living", x: 0, y: 0, width: 8, height: 6, is_outdoors: false },
          { id: "r_kitchen", area: "kitchen", x: 8, y: 0, width: 6, height: 6, is_outdoors: false },
        ],
        items: [{ entity: "light.living", x: 4, y: 3 }],
      },
    ],
    schedules: [],
    alarm: "alarm_control_panel.home",
  };
}

function sampleSnapshot(revision = 1, house = sampleHouse()): HouseSnapshot {
  return {
    house,
    areas: [
      {
        id: "living",
        name: "Living room",
        icon: "mdi:sofa",
        floor: "ground",
        temperature: "sensor.living_temp",
        humidity: null,
        occupancy: null,
      },
      {
        id: "kitchen",
        name: "Kitchen",
        icon: "mdi:silverware-fork-knife",
        floor: "ground",
        temperature: null,
        humidity: null,
        occupancy: null,
      },
    ],
    floors: [{ id: "ground", name: "Ground floor", level: 0 }],
    hints: [],
    has_occupancy: true,
    revision,
  };
}

function fakeGateway() {
  let listener: ((snapshot: HouseSnapshot) => void) | undefined;
  const gateway: HouseGateway = {
    subscribe: vi.fn(async (onSnapshot) => {
      listener = onSnapshot;
      return () => {
        listener = undefined;
      };
    }),
    save: vi.fn(async (_house, revision) => ({ revision: revision + 1 })),
    suggest: vi.fn(async () => ({
      lights: [{ entity: "light.kitchen_counter" }],
      heating: { climate: "climate.kitchen" },
    })),
    draft: vi.fn(async () => sampleHouse()),
    updateArea: vi.fn(async () => undefined),
    setEntityArea: vi.fn(async () => undefined),
    toggleLight: vi.fn(async () => undefined),
    setCoverPosition: vi.fn(async () => undefined),
  };
  return {
    gateway,
    push: (snapshot: HouseSnapshot) => listener?.(snapshot),
  };
}

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Expected value");
  return value;
}

describe("HouseStore", () => {
  test("the page before cannot cut off the one that took over", async () => {
    const stopped = vi.fn();
    const subscribe = vi.fn(async (on: (snapshot: HouseSnapshot) => void) => {
      on(sampleSnapshot(1));
      return stopped;
    });
    const store = new HouseStore({ subscribe } as unknown as HouseGateway);
    const [before, after] = [{}, {}];
    const changed = vi.fn();
    store.attach(before, () => undefined);
    await store.connect();
    store.attach(after, changed);
    store.release(before);
    expect(store.isConnected).toBe(true);
    store.edit({ ...sampleHouse(), alarm: null });
    expect(changed).toHaveBeenCalled();
    store.release(after);
    expect(store.isConnected).toBe(false);
    expect(stopped).toHaveBeenCalledOnce();
    expect(store.hasChanges).toBe(true);
  });

  test("a change by somebody else during a drag is a conflict, not overwritten", async () => {
    let push: (snapshot: HouseSnapshot) => void = () => undefined;
    const save = vi.fn().mockRejectedValue({ code: "conflict" });
    const gateway = {
      subscribe: async (on: typeof push) => {
        push = on;
        on(sampleSnapshot(1));
        return () => undefined;
      },
      save,
    } as unknown as HouseGateway;
    const store = new HouseStore(gateway, () => undefined);
    await store.connect();
    const dragged = { ...sampleHouse(), alarm: null };
    store.beginTransaction();
    push(sampleSnapshot(2));
    store.updateTransaction(dragged);
    expect(store.hasConflict).toBe(true);
    await expect(store.save()).rejects.toEqual({ code: "conflict" });
    expect(save).toHaveBeenCalledWith(dragged, 1);
  });

  test("tracks edits, undo stack, drag transactions, and discard", async () => {
    const { gateway, push } = fakeGateway();
    const onChange = vi.fn();
    const store = new HouseStore(gateway, onChange);
    await store.connect();
    push(sampleSnapshot(1));

    expect(store.hasChanges).toBe(false);
    expect(store.canUndo).toBe(false);

    // Discrete edit
    const first = togglePlugin(must(store.house), "alarm");
    store.edit(first);
    expect(store.hasChanges).toBe(true);
    expect(store.canUndo).toBe(true);
    expect(store.house?.plugins).not.toContain("alarm");

    // Continuous drag transaction coalesces multiple intermediate updates into a single undo entry.
    store.beginTransaction();
    store.updateTransaction(addLightToPlan(must(store.house), "ground", "light.a", 2, 2));
    store.updateTransaction(addLightToPlan(must(store.house), "ground", "light.a", 3, 2));
    store.updateTransaction(addLightToPlan(must(store.house), "ground", "light.a", 4, 2));
    store.endTransaction();

    expect(store.house?.plans[0]?.items.find((i) => i.entity === "light.a")?.x).toBe(4);
    store.undo();
    // Single undo reverted the entire drag transaction back to `first`.
    expect(store.house?.plans[0]?.items.find((i) => i.entity === "light.a")).toBeUndefined();
    expect(store.house?.plugins).not.toContain("alarm");

    // Second undo returns to server house and clears hasChanges.
    store.undo();
    expect(store.hasChanges).toBe(false);
    expect(store.canUndo).toBe(false);

    // Discard clears draft and undo stack.
    store.edit(togglePlugin(must(store.house), "lights"));
    store.discard();
    expect(store.hasChanges).toBe(false);
    expect(store.house?.plugins).toContain("lights");
  });

  test("preserves unsaved changes across remote updates and flags conflict", async () => {
    const { gateway, push } = fakeGateway();
    const store = new HouseStore(gateway, () => undefined);
    await store.connect();
    push(sampleSnapshot(1));

    store.edit(togglePlugin(must(store.house), "alarm"));
    expect(store.hasConflict).toBe(false);

    // Remote update arrives with revision 2.
    const remoteHouse = togglePlugin(sampleHouse(), "presence");
    push(sampleSnapshot(2, remoteHouse));

    // Local draft survives, while conflict is raised and server snapshot updates.
    expect(store.hasConflict).toBe(true);
    expect(store.hasChanges).toBe(true);
    expect(store.house?.plugins).not.toContain("alarm");
    expect(store.currentSnapshot?.revision).toBe(2);

    // Overwrite saves using the latest revision (2 -> 3).
    await store.save(true);
    expect(gateway.save).toHaveBeenCalledWith(expect.anything(), 2);
    expect(store.hasConflict).toBe(false);
    expect(store.hasChanges).toBe(false);
    expect(store.currentSnapshot?.revision).toBe(3);
  });

  test("handles server conflict error on save and keeps edits made while saving", async () => {
    const { gateway, push } = fakeGateway();
    let resolveSave: ((value: { readonly revision: number }) => void) | undefined;
    gateway.save = vi
      .fn()
      .mockRejectedValueOnce({ code: "conflict" })
      .mockImplementationOnce(
        () =>
          new Promise<{ readonly revision: number }>((resolve) => {
            resolveSave = resolve;
          }),
      );

    const store = new HouseStore(gateway, () => undefined);
    await store.connect();
    push(sampleSnapshot(1));

    store.edit(togglePlugin(must(store.house), "alarm"));
    await expect(store.save()).rejects.toEqual({ code: "conflict" });
    expect(store.hasConflict).toBe(true);

    const pending = store.save(true);
    // User edits again while save is in flight.
    store.edit(togglePlugin(must(store.house), "heating"));
    must(resolveSave)({ revision: 2 });
    await pending;

    // Newer edit survives and its base revision advances to 2.
    expect(store.hasChanges).toBe(true);
    expect(store.house?.plugins).not.toContain("heating");
  });

  test("disables undo while saving so an in-flight save cannot swallow an undo", async () => {
    const { gateway, push } = fakeGateway();
    let resolveSave: ((value: { readonly revision: number }) => void) | undefined;
    gateway.save = vi.fn(
      () =>
        new Promise<{ readonly revision: number }>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const store = new HouseStore(gateway, () => undefined);
    await store.connect();
    push(sampleSnapshot(1));

    store.edit(togglePlugin(must(store.house), "alarm"));
    expect(store.canUndo).toBe(true);

    const pending = store.save();
    expect(store.isSaving).toBe(true);
    expect(store.canUndo).toBe(false);
    store.undo();
    // Alarm stays toggled off (undo was ignored while saving).
    expect(store.house?.plugins).not.toContain("alarm");

    must(resolveSave)({ revision: 2 });
    await pending;
    expect(store.isSaving).toBe(false);
    expect(store.hasChanges).toBe(false);
  });

  test("suggest merges missing entities without clobbering existing settings", async () => {
    const { gateway, push } = fakeGateway();
    const store = new HouseStore(gateway, () => undefined);
    await store.connect();
    push(sampleSnapshot(1));

    await store.suggest("kitchen");
    expect(store.house?.areas["kitchen"]?.lights).toEqual([{ entity: "light.kitchen_counter" }]);
    expect(store.house?.areas["kitchen"]?.heating?.climate).toBe("climate.kitchen");
  });
});

describe("house-edits helpers", () => {
  test("adds and removes rooms, openings, lights, groups, and moves light areas", () => {
    let house = sampleHouse();
    const added = addRoomToPlan(house, "ground", "kitchen", false, {
      x: 0,
      y: 0,
      width: 20,
      height: 16,
    });
    house = added.house;
    expect(house.plans[0]?.rooms).toHaveLength(3);

    const opened = must(addOpeningToPlan(house, "ground", "door", added.room.id, "Side door"));
    house = opened.house;
    expect(house.openings).toHaveLength(2);

    // Removing the room detaches openings attached to it without deleting them.
    house = removeRoomFromPlan(house, "ground", added.room.id);
    expect(house.openings).toHaveLength(2);
    expect(house.openings.find((o) => o.id === opened.opening.id)?.place).toBeUndefined();

    house = removeOpening(house, opened.opening.id);
    house = removeOpening(house, "w1");
    expect(house.openings).toHaveLength(0);

    house = moveLightArea(house, "light.living", "kitchen");
    expect(house.areas["living"]?.lights).toEqual([]);
    expect(house.areas["kitchen"]?.lights).toEqual([{ entity: "light.living" }]);

    const grouped = addAreaGroup(house, "Main", ["living", "kitchen"]);
    expect(grouped.house.groups).toHaveLength(1);
    expect(grouped.group.areas).toEqual(["living", "kitchen"]);
  });

  test("adds, renames, removes floors without deleting openings, places openings, and merges drafts", () => {
    const base = sampleHouse();
    const added = addPlan(base, "Upstairs", "up");
    expect(added.house.plans).toHaveLength(2);
    expect(added.plan.floor).toBe("up");

    const renamed = renamePlan(added.house, added.plan.id, "First floor");
    expect(renamed.plans[1]?.name).toBe("First floor");

    // Removing Ground floor removes its rooms & items, detaches w1's place, keeps w1 itself.
    const removed = removePlan(renamed, "ground");
    expect(removed.plans).toHaveLength(1);
    expect(removed.openings).toHaveLength(1);
    expect(removed.openings[0]?.id).toBe("w1");
    expect(removed.openings[0]?.place).toBeUndefined();

    // Place w1 back once a room exists on the remaining plan.
    const withRoom = addRoomToPlan(removed, added.plan.id, "living", false, {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    });
    const placed = must(placeOpeningOnPlan(withRoom.house, added.plan.id, "w1"));
    expect(placed.planId).toBe(added.plan.id);
    expect(placed.house.openings[0]?.place?.room).toBe(withRoom.room.id);

    // applyDraftHouse keeps current plugins, groups, schedules and alarm.
    const current: House = {
      plugins: ["lights", "alarm"],
      areas: {},
      groups: [{ id: "g1", name: "Suite", icon: null, areas: ["living"] }],
      openings: [],
      plans: [],
      schedules: [
        {
          id: "normal",
          name: "Normal",
          color: null,
          is_enabled: true,
          condition: null,
          rows: {},
        },
      ],
      alarm: "alarm_control_panel.custom",
    };
    const merged = applyDraftHouse(current, base);
    expect(merged.plans).toEqual(base.plans);
    expect(merged.areas).toEqual(base.areas);
    expect(merged.openings).toEqual(base.openings);
    expect(merged.plugins).toEqual(current.plugins);
    expect(merged.groups).toEqual(current.groups);
    expect(merged.schedules).toEqual(current.schedules);
    expect(merged.alarm).toBe("alarm_control_panel.custom");
  });

  test("applyDraftHouse keeps existing area settings and openings, and attaches drafted places by contact or shutter", () => {
    const current: House = {
      plugins: ["lights", "openings"],
      areas: {
        living: {
          lights: [{ entity: "light.custom" }],
          heating: { climate: "climate.custom" },
        },
        kitchen: {},
      },
      groups: [{ id: "g1", name: "Suite", icon: null, areas: ["living"] }],
      openings: [
        {
          id: "my_win",
          kind: "window",
          area: "living",
          name: "My living window",
          contact: "binary_sensor.living_contact",
        },
        {
          id: "my_shutter",
          kind: "door",
          area: "living",
          name: "My patio door",
          shutter: "cover.patio",
        },
      ],
      plans: [],
      schedules: [],
      alarm: null,
    };
    const drafted: House = {
      plugins: ["lights"],
      areas: {
        living: { lights: [{ entity: "light.draft_living" }] },
        kitchen: { lights: [{ entity: "light.draft_kitchen" }] },
        hall: { lights: [{ entity: "light.draft_hall" }] },
      },
      groups: [],
      openings: [
        {
          id: "draft_o1",
          kind: "window",
          area: "living",
          contact: "binary_sensor.living_contact",
          shutter: "cover.new_paired",
          place: { room: "r_living", side: "top", at: 2, width: 2 },
        },
        {
          id: "draft_o2",
          kind: "window",
          area: "living",
          shutter: "cover.patio",
          place: { room: "r_living", side: "right", at: 3, width: 2 },
        },
        {
          id: "draft_o3",
          kind: "window",
          area: "kitchen",
          contact: "binary_sensor.kitchen_contact",
          place: { room: "r_kitchen", side: "top", at: 2, width: 2 },
        },
      ],
      plans: sampleHouse().plans,
      schedules: [],
      alarm: null,
    };

    const merged = applyDraftHouse(current, drafted);
    // Existing non-empty area settings win; empty or missing areas get drafted settings.
    expect(merged.areas["living"]).toEqual(current.areas["living"]);
    expect(merged.areas["kitchen"]).toEqual(drafted.areas["kitchen"]);
    expect(merged.areas["hall"]).toEqual(drafted.areas["hall"]);
    // Existing unplaced openings stay intact and inherit drafted places matching contact or shutter.
    expect(merged.openings.map((o) => o.id)).toEqual(["my_win", "my_shutter", "draft_o3"]);
    expect(merged.openings[0]).toEqual({
      ...current.openings[0],
      place: { room: "r_living", side: "top", at: 2, width: 2 },
    });
    expect(merged.openings[1]).toEqual({
      ...current.openings[1],
      place: { room: "r_living", side: "right", at: 3, width: 2 },
    });
    expect(merged.openings[2]).toEqual(drafted.openings[2]);
  });

  test("changing a room area moves its attached openings to the new area", () => {
    const house = sampleHouse();
    expect(house.openings[0]?.area).toBe("living");
    const moved = updateRoomInPlan(house, "ground", "r_living", { area: "kitchen" });
    expect(moved.plans[0]?.rooms[0]?.area).toBe("kitchen");
    expect(moved.openings[0]?.area).toBe("kitchen");
  });
});
