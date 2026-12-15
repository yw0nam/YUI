import { describe, expect, it, vi } from "vitest";
import { createUserMotions, type UserMotions, type UserMotionsStorage } from "./user-motions";

function memoryStorage(initial?: UserMotions): UserMotionsStorage & { load(): UserMotions | null } {
  let raw: string | null = initial ? JSON.stringify(initial) : null;
  return {
    load: () => (raw === null ? null : JSON.parse(raw)),
    save: (s) => {
      raw = JSON.stringify(s);
    },
  };
}

const WAVE_CLIP = { clipId: "cli1", file: "/app/motions/cli1.vrma", fileName: "wave.vrma" };

describe("createUserMotions", () => {
  it("adds results in order with names from file stems, appending _2 and _3 when taken", () => {
    const storage = memoryStorage();
    const store = createUserMotions({ storage });
    expect(store.current()).toEqual({ clips: [] });

    const names = store.add(
      [
        { clipId: "cli1", file: "/app/motions/cli1.vrma", fileName: "wave.vrma" },
        { clipId: "cli2", file: "/app/motions/cli2.vrma", fileName: "happy.vrma" },
        { clipId: "cli3", file: "/app/motions/cli3.vrma", fileName: "happy.vrma" },
        { clipId: "cli4", file: "/app/motions/cli4.vrma", fileName: "  VRMA_07 .vrma" },
      ],
      ["happy", "rock"],
    );

    expect(names).toEqual(["wave", "happy_2", "happy_3", "VRMA_07"]);
    expect(store.current()).toEqual({
      clips: [
        { clipId: "cli1", motionId: "wave", file: "/app/motions/cli1.vrma" },
        { clipId: "cli2", motionId: "happy_2", file: "/app/motions/cli2.vrma" },
        { clipId: "cli3", motionId: "happy_3", file: "/app/motions/cli3.vrma" },
        { clipId: "cli4", motionId: "VRMA_07", file: "/app/motions/cli4.vrma" },
      ],
    });
    expect(storage.load()).toEqual(store.current());
  });

  it("appends _2 and _3 against clips already in the library", () => {
    const store = createUserMotions({ storage: memoryStorage() });

    expect(store.add([WAVE_CLIP], [])).toEqual(["wave"]);
    expect(
      store.add(
        [
          { clipId: "cli2", file: "/app/motions/cli2.vrma", fileName: "wave.vrma" },
          { clipId: "cli3", file: "/app/motions/cli3.vrma", fileName: "wave.vrma" },
        ],
        [],
      ),
    ).toEqual(["wave_2", "wave_3"]);
    expect(store.current().clips.map((c) => c.motionId)).toEqual(["wave", "wave_2", "wave_3"]);
  });

  it("keeps names made at import within the rename rules", () => {
    const store = createUserMotions({ storage: memoryStorage() });

    expect(
      store.add(
        [
          { clipId: "cli1", file: "/app/motions/cli1.vrma", fileName: "a\u0000b.vrma" },
          { clipId: "cli2", file: "/app/motions/cli2.vrma", fileName: ".vrma" },
          {
            clipId: "cli3",
            file: "/app/motions/cli3.vrma",
            fileName: `${"x".repeat(45)}.vrma`,
          },
          { clipId: "cli4", file: "/app/motions/cli4.vrma", fileName: "  spaced .vrma" },
        ],
        [],
      ),
    ).toEqual(["ab", "motion", "x".repeat(40), "spaced"]);
  });

  it("truncates the base so an appended _2 still fits 40 characters", () => {
    const store = createUserMotions({ storage: memoryStorage() });
    const forty = "a".repeat(40);

    expect(store.add([{ ...WAVE_CLIP, fileName: `${forty}.vrma` }], [])).toEqual([forty]);
    expect(store.add([{ ...WAVE_CLIP, clipId: "cli2", fileName: `${forty}.vrma` }], [])).toEqual([
      `${"a".repeat(38)}_2`,
    ]);
  });

  it("renames a clip to its trimmed id and accepts its own name and 40 characters", () => {
    const store = createUserMotions({
      storage: memoryStorage({
        clips: [
          { clipId: "cli1", motionId: "wave", file: "/app/motions/cli1.vrma" },
          { clipId: "cli2", motionId: "spin", file: "/app/motions/cli2.vrma" },
        ],
      }),
    });

    expect(store.rename("cli1", "  groove  ", ["happy"])).toBe("ok");
    expect(store.current()).toEqual({
      clips: [
        { clipId: "cli1", motionId: "groove", file: "/app/motions/cli1.vrma" },
        { clipId: "cli2", motionId: "spin", file: "/app/motions/cli2.vrma" },
      ],
    });
    const forty = "g".repeat(40);
    expect(store.rename("cli1", `  ${forty}  `, ["happy"])).toBe("ok");
    expect(store.current().clips[0]).toEqual({
      clipId: "cli1",
      motionId: forty,
      file: "/app/motions/cli1.vrma",
    });
    expect(store.rename("cli1", forty, ["happy"])).toBe("ok");
    expect(store.current().clips[0]?.motionId).toBe(forty);
  });

  const RENAME_REFUSALS: Array<[string, string, "invalid" | "taken"]> = [
    ["an empty name", "", "invalid"],
    ["a blank name", "   ", "invalid"],
    ["a name over 40 characters", "x".repeat(41), "invalid"],
    ["a name with a control character", "a\u0007b", "invalid"],
    ["a built-in motion id", "happy", "taken"],
    ["another custom motion's id", "spin", "taken"],
  ];

  it.each(RENAME_REFUSALS)("refuses a rename with %s", (_label, motionId, expected) => {
    const initial: UserMotions = {
      clips: [
        { clipId: "cli1", motionId: "wave", file: "/app/motions/cli1.vrma" },
        { clipId: "cli2", motionId: "spin", file: "/app/motions/cli2.vrma" },
      ],
    };
    const store = createUserMotions({ storage: memoryStorage(initial) });

    expect(store.rename("cli1", motionId, ["happy"])).toBe(expected);
    expect(store.current()).toEqual(initial);
  });

  it("removes a clip and leaves the others in order", () => {
    const store = createUserMotions({
      storage: memoryStorage({
        clips: [
          { clipId: "cli1", motionId: "wave", file: "/app/motions/cli1.vrma" },
          { clipId: "cli2", motionId: "spin", file: "/app/motions/cli2.vrma" },
        ],
      }),
    });
    const seen = vi.fn();
    store.subscribe(seen);

    store.remove("cli1");
    expect(store.current()).toEqual({
      clips: [{ clipId: "cli2", motionId: "spin", file: "/app/motions/cli2.vrma" }],
    });
    expect(seen).toHaveBeenCalledTimes(1);
    store.remove("gone");
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("notifies subscribers on add and adopts another window's write on reload", () => {
    const storage = memoryStorage();
    const store = createUserMotions({ storage });
    const seen = vi.fn();
    store.subscribe(seen);

    store.add([WAVE_CLIP], []);
    expect(seen).toHaveBeenCalledWith({
      clips: [{ clipId: "cli1", motionId: "wave", file: "/app/motions/cli1.vrma" }],
    });

    storage.save({
      clips: [{ clipId: "cli9", motionId: "other", file: "/app/motions/cli9.vrma" }],
    });
    store.reloadFromStorage();
    expect(store.current()).toEqual({
      clips: [{ clipId: "cli9", motionId: "other", file: "/app/motions/cli9.vrma" }],
    });
  });

  it("keeps both windows' imports when two stores share storage", () => {
    const storage = memoryStorage();
    const windowA = createUserMotions({ storage });
    const windowB = createUserMotions({ storage });

    expect(windowA.add([WAVE_CLIP], [])).toEqual(["wave"]);
    expect(
      windowB.add([{ clipId: "cli2", file: "/app/motions/cli2.vrma", fileName: "wave.vrma" }], []),
    ).toEqual(["wave_2"]);
    expect(storage.load()).toEqual({
      clips: [
        { clipId: "cli1", motionId: "wave", file: "/app/motions/cli1.vrma" },
        { clipId: "cli2", motionId: "wave_2", file: "/app/motions/cli2.vrma" },
      ],
    });
    windowA.reloadFromStorage();
    expect(windowA.current()).toEqual(storage.load());
  });

  it("rejects a malformed stored library and starts empty", () => {
    let saved: unknown = null;
    const store = createUserMotions({
      storage: {
        load: () => ({ clips: "nope" }) as never,
        save: (s) => {
          saved = s;
        },
      },
    });

    expect(store.current()).toEqual({ clips: [] });
    expect(store.add([WAVE_CLIP], [])).toEqual(["wave"]);
    expect(saved).toEqual({
      clips: [{ clipId: "cli1", motionId: "wave", file: "/app/motions/cli1.vrma" }],
    });
  });
});
