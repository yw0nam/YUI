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

/** A storage that can be told to fail its saves, as a full localStorage does. */
function switchable() {
  const storage = memory();
  let failing = false;
  return {
    storage: {
      load: () => storage.load(),
      save: (state: Parameters<LettersStorage["save"]>[0]) => {
        if (failing) throw new Error("quota");
        storage.save(state);
      },
    } satisfies LettersStorage,
    failSaving() {
      failing = true;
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
    store.markRead(id, 1000, 2000);

    store.write({ id, text: "a long walk" }, 3000);

    expect(store.open()).toEqual([
      { id, text: "a long walk", written_at: 3000, read_at: null, closed_at: null },
    ]);
  });

  it("keeps the first time a letter was read", () => {
    const store = createLettersStore({ storage: memory() });
    const { id } = write(store, "a walk", 1000);

    store.markRead(id, 1000, 2000);
    store.markRead(id, 1000, 3000);

    expect(store.open()).toMatchObject([{ read_at: 2000 }]);
  });

  it.each([
    [
      "throwAway",
      (store: ReturnType<typeof createLettersStore>, id: string) => store.throwAway(id, 1000),
    ],
    [
      "markRead",
      (store: ReturnType<typeof createLettersStore>, id: string) => store.markRead(id, 1000, 5000),
    ],
  ])("%s with an older written_at changes nothing", (_name, act) => {
    const store = createLettersStore({ storage: memory() });
    const letter = write(store, "a walk", 2000);

    act(store, letter.id);

    expect(store.open()).toEqual([letter]);
  });

  it("moves a closed letter to past, where a new store reads it", () => {
    const storage = memory();
    const store = createLettersStore({ storage });
    const { id } = write(store, "a walk", 1000);

    expect(store.close(id, 2000)).toBe("ok");
    const reloaded = createLettersStore({ storage });

    expect(reloaded.open()).toEqual([]);
    expect(reloaded.past()).toEqual([
      { id, text: "a walk", written_at: 1000, read_at: null, closed_at: 2000 },
    ]);
  });

  it("answers the letter it throws away and keeps it in neither list", () => {
    const store = createLettersStore({ storage: memory() });
    const { id } = write(store, "a walk", 1000);

    expect(store.throwAway(id, 1000)).toEqual({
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

  it.each([
    ["write", "a write", "not_saved"],
    ["close", "a close", "not_saved"],
    ["throwAway", "a throw", null],
  ] as const)("leaves the record, answers the refusal and notifies nobody when %s fails to save", (op, _name, answer) => {
    const s = switchable();
    const store = createLettersStore({ storage: s.storage });
    const letter = write(store, "a walk", 1000);
    const seen: unknown[] = [];
    store.subscribe((state) => seen.push(state));
    s.failSaving();

    const result =
      op === "write"
        ? store.write({ text: "a song" }, 2000)
        : op === "close"
          ? store.close(letter.id, 2000)
          : store.throwAway(letter.id, letter.written_at);

    expect(result).toBe(answer);
    expect(store.open()).toEqual([letter]);
    expect(seen).toEqual([]);
  });

  it("notifies once for a write that saves and nobody for one that is not saved", () => {
    const s = switchable();
    const store = createLettersStore({ storage: s.storage });
    const seen: unknown[] = [];
    store.subscribe((state) => seen.push(state));

    expect(store.write({ text: "a walk" }, 1000)).toMatchObject({ text: "a walk" });
    expect(seen).toHaveLength(1);

    s.failSaving();
    expect(store.write({ text: "a song" }, 2000)).toBe("not_saved");
    expect(seen).toHaveLength(1);
    expect(store.open()).toMatchObject([{ text: "a walk" }]);
  });
});
