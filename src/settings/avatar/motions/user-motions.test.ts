import { describe, expect, it } from "vitest";
import {
  createUserMotions,
  type UserMotionClip,
  type UserMotions,
  type UserMotionsStorage,
} from "./user-motions";

function memoryStorage(initial?: UserMotions): UserMotionsStorage & { load(): UserMotions | null } {
  let raw: string | null = initial ? JSON.stringify(initial) : null;
  return {
    load: () => (raw === null ? null : JSON.parse(raw)),
    save: (s) => {
      raw = JSON.stringify(s);
    },
  };
}

type AddResult = { clipId: string; file: string; fileName: string };
const FORTY_A = "a".repeat(40);

const NAMING: Array<[string, UserMotionClip[], AddResult[], string[], string[]]> = [
  [
    "stems trimmed with case kept, built-in collisions get _2 and _3 in order",
    [],
    [
      { clipId: "cli1", file: "/app/motions/cli1.vrma", fileName: "wave.vrma" },
      { clipId: "cli2", file: "/app/motions/cli2.vrma", fileName: "happy.vrma" },
      { clipId: "cli3", file: "/app/motions/cli3.vrma", fileName: "happy.vrma" },
      { clipId: "cli4", file: "/app/motions/cli4.vrma", fileName: "  VRMA_07 .vrma" },
    ],
    ["happy", "rock"],
    ["wave", "happy_2", "happy_3", "VRMA_07"],
  ],
  [
    "library collisions get _2 and _3",
    [{ clipId: "pre1", motionId: "wave", file: "/app/motions/pre1.vrma" }],
    [
      { clipId: "cli2", file: "/app/motions/cli2.vrma", fileName: "wave.vrma" },
      { clipId: "cli3", file: "/app/motions/cli3.vrma", fileName: "wave.vrma" },
    ],
    [],
    ["wave_2", "wave_3"],
  ],
  [
    "import names drop control characters, trim, truncate to 40 and fall back to motion",
    [],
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
    ["ab", "motion", "x".repeat(40), "spaced"],
  ],
  [
    "a 40-character stem is truncated so an appended _2 also fits 40 characters",
    [],
    [
      { clipId: "cli1", file: "/app/motions/cli1.vrma", fileName: `${FORTY_A}.vrma` },
      { clipId: "cli2", file: "/app/motions/cli2.vrma", fileName: `${FORTY_A}.vrma` },
    ],
    [],
    [FORTY_A, `${"a".repeat(38)}_2`],
  ],
];

describe("createUserMotions", () => {
  it.each(NAMING)("%s", (_label, existing, results, builtInIds, expected) => {
    const storage = memoryStorage(existing.length > 0 ? { clips: existing } : undefined);
    const store = createUserMotions({ storage });

    expect(store.add(results, builtInIds)).toEqual(expected);
    const added = store.current().clips.slice(existing.length);
    expect(added.map((clip) => clip.motionId)).toEqual(expected);
    expect(added.map((clip) => clip.clipId)).toEqual(results.map((r) => r.clipId));
    expect(added.map((clip) => clip.file)).toEqual(results.map((r) => r.file));
    expect(storage.load()).toEqual(store.current());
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
    const storage = memoryStorage({
      clips: [
        { clipId: "cli1", motionId: "wave", file: "/app/motions/cli1.vrma" },
        { clipId: "cli2", motionId: "spin", file: "/app/motions/cli2.vrma" },
      ],
    });
    const store = createUserMotions({ storage });

    store.remove("cli1");
    expect(store.current()).toEqual({
      clips: [{ clipId: "cli2", motionId: "spin", file: "/app/motions/cli2.vrma" }],
    });
    expect(storage.load()).toEqual(store.current());
    store.remove("gone");
    expect(store.current()).toEqual({
      clips: [{ clipId: "cli2", motionId: "spin", file: "/app/motions/cli2.vrma" }],
    });
  });
});
