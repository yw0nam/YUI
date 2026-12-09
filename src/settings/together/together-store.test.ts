import { describe, expect, it } from "vitest";
import { createTogetherStore, type TogetherRecord } from "./together-store";

/** In-memory storage seeded with a raw stored value. */
function memory(stored: unknown = null) {
  let value = stored;
  return {
    load: () => value as TogetherRecord | null,
    save: (record: TogetherRecord | null) => {
      value = record;
    },
  };
}

const NOV_2 = new Date(2026, 10, 2, 9, 0).getTime();
const DEC_9 = new Date(2026, 11, 9, 9, 0).getTime();

describe("createTogetherStore", () => {
  it("counts the first day as day one and today from it", () => {
    const store = createTogetherStore({ storage: memory() });
    store.meet(NOV_2);

    expect(store.read(NOV_2)).toEqual({ first_met_on: "2026-11-02", day: 1 });
    expect(store.read(DEC_9)).toEqual({ first_met_on: "2026-11-02", day: 38 });
  });

  it("keeps the first meeting when meet runs again on a later day", () => {
    const store = createTogetherStore({ storage: memory() });
    store.meet(NOV_2);

    store.meet(DEC_9);

    expect(store.read(DEC_9)).toEqual({ first_met_on: "2026-11-02", day: 38 });
  });

  it("reads nothing before the first meeting", () => {
    expect(createTogetherStore({ storage: memory() }).read(NOV_2)).toBeNull();
  });

  it("counts one more day across midnight", () => {
    const store = createTogetherStore({ storage: memory() });
    store.meet(NOV_2);

    expect(store.read(new Date(2026, 10, 30, 23, 59).getTime())?.day).toBe(29);
    expect(store.read(new Date(2026, 11, 1, 0, 1).getTime())?.day).toBe(30);
  });

  it("reads a future meeting as day one and a value that is not a date as nothing", () => {
    const future = createTogetherStore({ storage: memory({ first_met_on: "2026-12-20" }) });

    expect(future.read(DEC_9)).toEqual({ first_met_on: "2026-12-20", day: 1 });

    for (const first_met_on of ["2026-02-30", "x"]) {
      const store = createTogetherStore({ storage: memory({ first_met_on }) });
      expect(store.read(DEC_9)).toBeNull();
    }
  });
});
