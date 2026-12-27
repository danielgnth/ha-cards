import { describe, expect, test, vi } from "vitest";
import type { House, HouseSnapshot, PlanRoom, Surroundings, Wall } from "#shared/domain";
import { HouseStore } from "../src/pages/areas/house-store";
import type { HouseGateway } from "../src/shared/areas-kit/gateway";
import {
  addAreaGroup,
  addBuilding,
  addPlan,
  applyDraftHouse,
  moveLightArea,
  removePlan,
  renamePlan,
  togglePlugin,
} from "../src/shared/house/edits";
import {
  addItemToPlan,
  attachExistingOpeningToPlan,
  removeOpening,
  removeRoomFromPlan,
  updateRoomInPlan,
} from "../src/shared/house/edits-plan";

/** Two rooms next to each other, 4 and 3 metres wide. */
function sampleHouse(): House {
  return {
    ...EMPTY,
    areas: {
      living: { lights: [{ entity: "light.living" }], heating: { climate: "climate.living" } },
      kitchen: {},
    },
    openings: [
      {
        ...{ id: "w1", kind: "window", area: "living", name: "Living window" },
        place: { plan: "ground", wall: "north", at: 2, width: 1, side: "right" },
      },
    ],
    buildings: [{ id: "house", name: "House", kind: "house" }],
    plans: [
      {
        ...{ id: "ground", name: "Ground floor", building: "house", floor: "ground", level: 0 },
        height: 2.6,
        walls: [
          wall("north", 0, 0, 4, 0),
          wall("north_east", 4, 0, 7, 0),
          wall("east", 7, 0, 7, 3),
          wall("south_east", 7, 3, 4, 3),
          wall("south", 4, 3, 0, 3),
          wall("west", 0, 3, 0, 0),
          wall("middle", 4, 0, 4, 3),
        ],
        rooms: [room("r_living", "living", 0, 4), room("r_kitchen", "kitchen", 4, 3)],
        items: [{ id: "lamp", kind: "light", entity: "light.living", x: 2, y: 1.5 }],
        ...{ objects: [], roofs: [] },
      },
    ],
    alarm: "alarm_control_panel.home",
  };
}

const EMPTY: House = {
  plugins: ["lights", "heating", "openings", "presence", "alarm"],
  ...{ areas: {}, groups: [], openings: [], buildings: [], plans: [], trackers: [] },
  ...{
    presets: {},
    by_hand: { minutes: 120, end: "duration" },
    north: 0,
    schedules: [],
    alarm: null,
  },
};

const wall = (id: string, x0: number, y0: number, x1: number, y1: number): Wall => ({
  ...{ id, kind: id === "middle" ? "inner" : "outer" },
  ...{ begin: { x: x0, y: y0 }, end: { x: x1, y: y1 } },
});

const room = (id: string, area: string, x: number, width: number): PlanRoom => ({
  ...{ id, kind: "room", area },
  outline: [
    { x, y: 0 },
    { x: x + width, y: 0 },
    { x: x + width, y: 3 },
    { x, y: 3 },
  ],
});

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
    surroundings: 0,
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
    expect(save).toHaveBeenCalledWith(dragged, 1, undefined);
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
    for (const x of [2, 3, 4]) {
      const { house } = addItemToPlan(first, "ground", "light", x, 2, { entity: "light.a" });
      store.updateTransaction(house);
    }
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
    expect(gateway.save).toHaveBeenCalledWith(expect.anything(), 2, undefined);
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
  test("removing a room keeps its window, and its light can move to another area", () => {
    const house = removeRoomFromPlan(sampleHouse(), "ground", "r_living");
    expect(house.plans[0]?.rooms).toHaveLength(1);
    expect(house.openings).toHaveLength(1);
    expect(removeOpening(house, "w1").openings).toEqual([]);

    const moved = moveLightArea(house, "light.living", "kitchen");
    expect(moved.areas["living"]?.lights).toEqual([]);
    expect(moved.areas["kitchen"]?.lights).toEqual([{ entity: "light.living" }]);

    const { house: grouped, group } = addAreaGroup(house, "Main", ["living", "kitchen"]);
    expect(grouped.groups).toEqual([group]);
    expect(group.areas).toEqual(["living", "kitchen"]);
  });

  test("a floor that is removed keeps its windows, which can be placed again", () => {
    const { house, plan } = addPlan(sampleHouse(), {
      name: "Upstairs",
      floor: "up",
      building: "house",
    });
    expect(plan).toMatchObject({ floor: "up", level: 1 });
    expect(renamePlan(house, plan.id, "First floor").plans[1]?.name).toBe("First floor");

    const removed = removePlan(house, "ground");
    expect(removed.plans).toHaveLength(1);
    expect(removed.openings[0]).toMatchObject({ id: "w1", name: "Living window" });
    expect(removed.openings[0]?.place).toBeUndefined();
    const place = must(sampleHouse().openings[0]?.place);
    const placed = attachExistingOpeningToPlan(removed, "w1", place, null);
    expect(placed.openings[0]).toMatchObject({ area: "living", place });
  });

  test("without floors, there is no building, and none hangs in the air", () => {
    const { house: two, plan: garage } = addBuilding(sampleHouse(), "Garage", "garage", "Floor");
    expect(removePlan(two, garage.id).buildings).toEqual(sampleHouse().buildings);
    const { house, plan } = addPlan(two, { name: "Upstairs", building: "house" });
    const lower = addPlan(house, { name: "Basement", building: "house", isBelow: true });
    const removed = removePlan(lower.house, "ground");
    const levels = removed.plans.map(({ id, level }) => [id, level]);
    expect(levels).toContainEqual([plan.id, 0]);
    expect(levels).toContainEqual([lower.plan.id, -1]);
  });

  test("starting with the areas of Home Assistant keeps everything that is there", () => {
    const current: House = {
      ...EMPTY,
      ...{ plugins: ["lights", "alarm"], alarm: "alarm_control_panel.custom" },
      areas: { living: { lights: [{ entity: "light.custom" }] }, kitchen: {} },
      groups: [{ id: "g1", name: "Suite", icon: null, areas: ["living"] }],
      openings: [
        { id: "mine", kind: "window", area: "living", contact: "binary_sensor.living_contact" },
        { id: "door", kind: "door", area: "living", shutter: "cover.patio" },
      ],
    };
    const drafted: House = {
      ...sampleHouse(),
      areas: {
        living: { lights: [{ entity: "light.draft_living" }] },
        kitchen: { lights: [{ entity: "light.draft_kitchen" }] },
      },
      openings: [
        { id: "d1", kind: "window", area: "living", contact: "binary_sensor.living_contact" },
        { id: "d2", kind: "window", area: "living", shutter: "cover.patio" },
        { id: "d3", kind: "window", area: "kitchen", contact: "binary_sensor.kitchen" },
      ],
    };
    const merged = applyDraftHouse(current, drafted);
    expect(merged.areas["living"]).toEqual(current.areas["living"]);
    expect(merged.areas["kitchen"]).toEqual(drafted.areas["kitchen"]);
    expect(merged.openings.map(({ id }) => id)).toEqual(["mine", "door", "d3"]);
    expect(merged.plans).toEqual(drafted.plans);
    for (const key of ["plugins", "groups", "schedules", "alarm"] as const) {
      expect(merged[key]).toEqual(current[key]);
    }
  });

  test("changing a room area moves its attached openings to the new area", () => {
    const moved = updateRoomInPlan(sampleHouse(), "ground", "r_living", { area: "study" });
    expect(moved.plans[0]?.rooms[0]?.area).toBe("study");
    expect(moved.openings[0]?.area).toBe("study");
  });
});

describe("what is around the house", () => {
  const around = (name: string): Surroundings => ({
    x: 0,
    y: 0,
    grids: [],
    neighbours: [],
    sources: [name],
  });
  /** What Home Assistant does: stores both or neither, and tells everybody. */
  const server = (stored: Surroundings | null = null) => {
    const state = { house: sampleHouse(), around: stored, revision: 1, count: stored ? 1 : 0 };
    const saved: (Surroundings | null)[] = [];
    const listeners = new Set<(snapshot: HouseSnapshot) => void>();
    const control = { isBroken: false, hold: undefined as Promise<void> | undefined };
    const snapshot = (): HouseSnapshot => ({
      ...sampleSnapshot(state.revision),
      house: state.house,
      surroundings: state.count,
    });
    const gateway: HouseGateway = {
      ...fakeGateway().gateway,
      subscribe: async (listener) => {
        listeners.add(listener);
        listener(snapshot());
        return () => listeners.delete(listener);
      },
      surroundings: async () => state.around,
      save: async (house, revision, next) => {
        if (control.isBroken) throw new Error("Gone");
        if (revision !== state.revision) throw Object.assign(new Error(), { code: "conflict" });
        state.house = house;
        state.revision++;
        if (next !== undefined) {
          saved.push(next);
          state.around = next;
          state.count++;
        }
        const result = { revision: state.revision, surroundings: state.count };
        for (const listener of listeners) listener(snapshot());
        await control.hold;
        return result;
      },
    };
    return { state, saved, control, gateway };
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve));
  const tab = async (gateway: HouseGateway) => {
    const store = new HouseStore(gateway);
    await store.connect();
    await settled();
    const change = (name: string, next?: Surroundings | null) =>
      store.edit({ ...must(store.house), alarm: `alarm_control_panel.${name}` }, next);
    return { store, change };
  };
  const open = async (stored: Surroundings | null = null) => {
    const home = server(stored);
    return { ...home, ...(await tab(home.gateway)) };
  };
  const nameOf = (store: HouseStore) => store.surroundings?.sources[0];

  test("goes back and forth with the house it belongs to", async () => {
    const { store, saved, change } = await open(around("old"));
    change("first");
    change("map", around("new"));
    change("later");
    expect(nameOf(store)).toBe("new");
    store.undo();
    expect(nameOf(store)).toBe("new");
    store.undo();
    expect(nameOf(store)).toBe("old");
    store.redo();
    expect(nameOf(store)).toBe("new");
    store.undo();
    await store.save();
    // What was taken back is not stored.
    expect(saved).toEqual([]);
  });

  test("survives a page that comes and goes, and can be removed", async () => {
    const { store, saved, change } = await open(around("old"));
    change("map", around("new"));
    store.release({});
    await store.connect();
    expect(nameOf(store)).toBe("new");
    store.discard();
    expect(nameOf(store)).toBe("old");
    change("without", null);
    expect(store.surroundings).toBeNull();
    await store.save();
    expect(saved).toEqual([null]);
    expect(store.hasChanges).toBe(false);
    expect(store.surroundings).toBeNull();
  });

  test("is not stored without the house, and can be saved again", async () => {
    const { store, saved, change, control } = await open();
    change("map", around("new"));
    control.isBroken = true;
    await expect(store.save()).rejects.toThrow();
    expect(store.hasChanges).toBe(true);
    expect(nameOf(store)).toBe("new");
    control.isBroken = false;
    await store.save();
    expect(saved).toEqual([around("new")]);
    expect(store.hasChanges).toBe(false);
    expect(nameOf(store)).toBe("new");
  });

  test("comes together with a house that was saved in another tab", async () => {
    const home = server(around("0"));
    const [one, two] = [await tab(home.gateway), await tab(home.gateway)];
    one.change("15", around("15"));
    await one.store.save();
    await settled();
    expect(two.store.house?.alarm).toBe("alarm_control_panel.15");
    expect(nameOf(two.store)).toBe("15");
    two.change("30", around("30"));
    await two.store.save();
    await settled();
    expect(home.state.around?.sources).toEqual(["30"]);
    expect(nameOf(one.store)).toBe("30");
    expect(one.store.hasChanges).toBe(false);
  });

  test("stays with a draft when another tab saves something else", async () => {
    const home = server(around("0"));
    const [one, two] = [await tab(home.gateway), await tab(home.gateway)];
    two.change("mine");
    one.change("theirs", around("theirs"));
    await one.store.save();
    await settled();
    expect(two.store.hasConflict).toBe(true);
    expect(nameOf(two.store)).toBe("0");
    await two.store.save(true);
    expect(home.state.house.alarm).toBe("alarm_control_panel.mine");
    expect(home.state.around?.sources).toEqual(["0"]);
  });

  test("a change while saving is not stored with the house from before", async () => {
    const { store, state, change, control } = await open(around("0"));
    let release: () => void = () => undefined;
    control.hold = new Promise((resolve) => {
      release = resolve;
    });
    change("30", around("30"));
    const saving = store.save();
    change("60", around("60"));
    release();
    await saving;
    expect([state.house.alarm, state.around?.sources[0]]).toEqual(["alarm_control_panel.30", "30"]);
    expect(nameOf(store)).toBe("60");
    store.discard();
    await settled();
    expect([store.house?.alarm, nameOf(store)]).toEqual(["alarm_control_panel.30", "30"]);
    expect(store.hasConflict).toBe(false);
  });
});
