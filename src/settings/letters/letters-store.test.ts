import { describe, expect, it } from "vitest";
import { createLettersStore, type Letter, type LettersStorage } from "./letters-store";

function memory(): LettersStorage {
  let value: unknown = null;
  return {
    load: () => value as ReturnType<LettersStorage["load"]>,
    save: (state) => {
      value = JSON.parse(JSON.stringify(state));
    },
  };
}

function write(store: ReturnType<typeof createLettersStore>, text: string, now: number): Letter {
  return store.write({ text }, now) as Letter;
}

describe("createLettersStore", () => {
  it("refuses a fourth open letter and accepts a rewrite of one of the three", () => {
    const store = createLettersStore({ storage: memory() });
    const first = write(store, "a walk", 1000);
    write(store, "a book", 2000);
    write(store, "a song", 3000);

    expect(store.write({ text: "a film" }, 4000)).toBe("full");
    expect(store.write({ id: first.id, text: "a long walk" }, 5000)).toMatchObject({
      text: "a long walk",
    });
    expect(store.open().map((l) => l.text)).toEqual(["a long walk", "a song", "a book"]);
  });

  it("makes a rewritten letter unread", () => {
    const store = createLettersStore({ storage: memory() });
    const { id } = write(store, "a walk", 1000);
    store.markRead(id, 2000);

    store.write({ id, text: "a long walk" }, 3000);

    expect(store.open()).toEqual([
      { id, text: "a long walk", written_at: 3000, read_at: null, closed_at: null },
    ]);
  });

  it("keeps the first time a letter was read", () => {
    const store = createLettersStore({ storage: memory() });
    const { id } = write(store, "a walk", 1000);

    store.markRead(id, 2000);
    store.markRead(id, 3000);

    expect(store.open()).toMatchObject([{ read_at: 2000 }]);
  });

  it("moves a closed letter to past, where a new store reads it", () => {
    const storage = memory();
    const store = createLettersStore({ storage });
    const { id } = write(store, "a walk", 1000);

    store.close(id, 2000);
    const reloaded = createLettersStore({ storage });

    expect(reloaded.open()).toEqual([]);
    expect(reloaded.past()).toEqual([
      { id, text: "a walk", written_at: 1000, read_at: null, closed_at: 2000 },
    ]);
  });

  it("answers the letter it throws away and keeps it in neither list", () => {
    const store = createLettersStore({ storage: memory() });
    const { id } = write(store, "a walk", 1000);

    expect(store.throwAway(id)).toEqual({
      id,
      text: "a walk",
      written_at: 1000,
      read_at: null,
      closed_at: null,
    });
    expect(store.open()).toEqual([]);
    expect(store.past()).toEqual([]);
  });

  it("answers not_saved and keeps the open letters when the save fails", () => {
    const store = createLettersStore({
      storage: {
        load: () => null,
        save: () => {
          throw new Error("quota");
        },
      },
    });

    expect(store.write({ text: "a walk" }, 1000)).toBe("not_saved");
    expect(store.open()).toEqual([]);
  });
});
