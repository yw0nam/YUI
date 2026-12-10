import { describe, expect, it } from "vitest";
import { validateMotions } from "./motions";
import { ConfigError } from "./shared";

const FILE = "motions.json";

/** Minimal valid single-entry registry. */
function baseEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    vrma_path: "/motions/idle.vrma",
    kind: "ambient",
    loop: true,
    priority: 0,
    interrupt_policy: "replace",
    ...overrides,
  };
}

function expectIssue(raw: unknown, fragment: string): void {
  try {
    validateMotions(FILE, raw);
    expect.unreachable("validateMotions should have thrown");
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    const err = e as ConfigError;
    expect(err.file).toBe(FILE);
    expect(
      err.issues.some((i) => i.includes(fragment)),
      err.issues.join("; "),
    ).toBe(true);
  }
}

describe("validateMotions — happy path", () => {
  it("accepts a minimal valid entry", () => {
    const out = validateMotions(FILE, { idle: baseEntry() });
    expect(out.idle).toEqual(baseEntry());
  });

  it("accepts a full entry with all optional fields (cycle motion)", () => {
    const entry = baseEntry({
      loop: true,
      variants: ["/motions/a.vrma", "/motions/b.vrma"],
      variant_policy: "random",
      cycle_dwell_ms: 500,
      fade_ms: 200,
      broker_publish: false,
    });
    const out = validateMotions(FILE, { window_sit: entry });
    expect(out.window_sit).toEqual(entry);
  });

  it("accepts a pingpong entry with loop_cycles", () => {
    const entry = baseEntry({
      loop: true,
      pingpong: true,
      loop_cycles: [1, 3],
    });
    const out = validateMotions(FILE, { sway: entry });
    expect(out.sway).toEqual(entry);
  });

  it("passes through multiple ids independently", () => {
    const out = validateMotions(FILE, {
      idle: baseEntry(),
      drag: baseEntry({ kind: "reactive", priority: 80 }),
    });
    expect(Object.keys(out)).toEqual(["idle", "drag"]);
  });
});

describe("validateMotions — top-level shape", () => {
  it("rejects non-object raw", () => {
    expectIssue([], "not an object");
    expectIssue("x", "not an object");
    expectIssue(null, "not an object");
  });

  it("rejects an empty registry", () => {
    expectIssue({}, "at least one motion must be registered");
  });

  it("rejects a non-object entry", () => {
    expectIssue({ idle: "not-an-object" }, "entry is not an object");
  });
});

describe("validateMotions — field validation", () => {
  it("rejects vrma_path missing the .vrma extension", () => {
    expectIssue({ idle: baseEntry({ vrma_path: "/motions/idle.fbx" }) }, "vrma_path");
  });

  it("rejects vrma_path that isn't a string", () => {
    expectIssue({ idle: baseEntry({ vrma_path: 42 }) }, "vrma_path");
  });

  it("rejects an unknown kind", () => {
    expectIssue({ idle: baseEntry({ kind: "bogus" }) }, "kind must be");
  });

  it("rejects a non-boolean loop", () => {
    expectIssue({ idle: baseEntry({ loop: "yes" }) }, "loop must be a boolean");
  });

  it("rejects priority below 0", () => {
    expectIssue(
      { idle: baseEntry({ priority: -1 }) },
      "priority must be a finite number in [0, 100]",
    );
  });

  it("rejects priority above 100", () => {
    expectIssue(
      { idle: baseEntry({ priority: 101 }) },
      "priority must be a finite number in [0, 100]",
    );
  });

  it("rejects NaN priority", () => {
    expectIssue(
      { idle: baseEntry({ priority: Number.NaN }) },
      "priority must be a finite number in [0, 100]",
    );
  });

  it("rejects Infinity priority", () => {
    expectIssue(
      { idle: baseEntry({ priority: Number.POSITIVE_INFINITY }) },
      "priority must be a finite number in [0, 100]",
    );
  });

  it("rejects an unknown interrupt_policy", () => {
    expectIssue({ idle: baseEntry({ interrupt_policy: "bogus" }) }, "interrupt_policy must be");
  });
});

describe("validateMotions — variants / variant_policy", () => {
  it("rejects variants that isn't an array", () => {
    expectIssue(
      { idle: baseEntry({ variants: "not-array" }) },
      "variants must be an array of strings",
    );
  });

  it("rejects a variants array with non-string entries", () => {
    expectIssue(
      { idle: baseEntry({ variants: ["/a.vrma", 1] }) },
      "variants must be an array of strings",
    );
  });

  it("rejects a single-item variants array (needs >=2)", () => {
    expectIssue(
      { idle: baseEntry({ variants: ["/a.vrma"] }) },
      "variants must have at least 2 entries",
    );
  });

  it("rejects a variants entry not ending in .vrma", () => {
    expectIssue(
      { idle: baseEntry({ variants: ["/a.vrma", "/b.fbx"] }) },
      "variants entries must end in .vrma",
    );
  });

  it("rejects an unknown variant_policy", () => {
    expectIssue(
      { idle: baseEntry({ variants: ["/a.vrma", "/b.vrma"], variant_policy: "bogus" }) },
      "variant_policy must be",
    );
  });

  it("rejects variant_policy set without variants (dead field)", () => {
    expectIssue(
      { idle: baseEntry({ variant_policy: "random" }) },
      "variant_policy has no meaning without variants",
    );
  });
});

describe("validateMotions — broker_publish", () => {
  it("rejects a non-boolean broker_publish", () => {
    expectIssue(
      { idle: baseEntry({ broker_publish: "true" }) },
      "broker_publish must be a boolean",
    );
  });
});

describe("validateMotions — fallback", () => {
  it("rejects a fallback naming an unknown id, naming both ids", () => {
    expectIssue(
      { idle: baseEntry({ fallback: "bogus" }) },
      'idle.fallback "bogus" is not a registered motion id',
    );
  });

  it("rejects a fallback naming the entry's own id", () => {
    expectIssue(
      { idle: baseEntry({ fallback: "idle" }) },
      "idle.fallback must not name its own id",
    );
  });

  it("passes a fallback naming another registered id through", () => {
    const out = validateMotions(FILE, {
      idle: baseEntry(),
      free: baseEntry({ vrma_path: "/motions/idle_04.vrma", fallback: "idle" }),
    });
    expect(out.free.fallback).toBe("idle");
  });
});

describe("validateMotions — cycle_dwell_ms", () => {
  it("rejects a non-integer", () => {
    expectIssue(
      {
        idle: baseEntry({
          loop: true,
          variants: ["/a.vrma", "/b.vrma"],
          cycle_dwell_ms: 100.5,
        }),
      },
      "cycle_dwell_ms must be an integer in [0, 60000]",
    );
  });

  it("rejects a negative value", () => {
    expectIssue(
      {
        idle: baseEntry({
          loop: true,
          variants: ["/a.vrma", "/b.vrma"],
          cycle_dwell_ms: -1,
        }),
      },
      "cycle_dwell_ms must be an integer in [0, 60000]",
    );
  });

  it("rejects a value above 60000", () => {
    expectIssue(
      {
        idle: baseEntry({
          loop: true,
          variants: ["/a.vrma", "/b.vrma"],
          cycle_dwell_ms: 60001,
        }),
      },
      "cycle_dwell_ms must be an integer in [0, 60000]",
    );
  });

  it("rejects cycle_dwell_ms on a non-cycle motion (dead field)", () => {
    expectIssue(
      { idle: baseEntry({ loop: false, cycle_dwell_ms: 500 }) },
      "cycle_dwell_ms is valid only for a cycle motion (variants>1 + loop)",
    );
  });
});

describe("validateMotions — pingpong / loop_cycles", () => {
  it("rejects a non-boolean pingpong", () => {
    expectIssue(
      { idle: baseEntry({ loop: true, pingpong: "true" }) },
      "pingpong must be a boolean",
    );
  });

  it("rejects pingpong:true without loop:true", () => {
    expectIssue(
      { idle: baseEntry({ loop: false, pingpong: true }) },
      "pingpong:true requires loop:true",
    );
  });

  it("rejects pingpong:true combined with crossfade_loop:true", () => {
    expectIssue(
      { idle: baseEntry({ loop: true, pingpong: true, crossfade_loop: true }) },
      "pingpong and crossfade_loop are mutually exclusive",
    );
  });

  it("rejects loop_cycles without pingpong:true (dead field)", () => {
    expectIssue(
      { idle: baseEntry({ loop: true, loop_cycles: [1, 2] }) },
      "loop_cycles has no meaning without pingpong:true",
    );
  });

  it("rejects loop_cycles that isn't a 2-element array", () => {
    expectIssue(
      { idle: baseEntry({ loop: true, pingpong: true, loop_cycles: [1] }) },
      "loop_cycles must be an array of 2 positive integers with lo<=hi",
    );
  });

  it("rejects loop_cycles with lo > hi", () => {
    expectIssue(
      { idle: baseEntry({ loop: true, pingpong: true, loop_cycles: [3, 1] }) },
      "loop_cycles must be an array of 2 positive integers with lo<=hi",
    );
  });

  it("rejects loop_cycles with a zero/non-positive entry", () => {
    expectIssue(
      { idle: baseEntry({ loop: true, pingpong: true, loop_cycles: [0, 2] }) },
      "loop_cycles must be an array of 2 positive integers with lo<=hi",
    );
  });

  it("rejects loop_cycles with a non-integer entry", () => {
    expectIssue(
      { idle: baseEntry({ loop: true, pingpong: true, loop_cycles: [1, 2.5] }) },
      "loop_cycles must be an array of 2 positive integers with lo<=hi",
    );
  });
});

describe("validateMotions — root_lock_y", () => {
  it("passes root_lock_y through", () => {
    const out = validateMotions(FILE, { idle: baseEntry({ root_lock_y: true }) });
    expect(out.idle.root_lock_y).toBe(true);
  });

  it("leaves root_lock_y absent when the entry omits it", () => {
    const out = validateMotions(FILE, { idle: baseEntry({}) });
    expect(out.idle.root_lock_y).toBeUndefined();
  });

  it("rejects a non-boolean root_lock_y", () => {
    expectIssue({ idle: baseEntry({ root_lock_y: "true" }) }, "root_lock_y must be a boolean");
  });
});

describe("validateMotions — grounded", () => {
  it("passes grounded through", () => {
    const out = validateMotions(FILE, { idle: baseEntry({ grounded: true }) });
    expect(out.idle.grounded).toBe(true);
  });

  it("rejects a non-boolean grounded", () => {
    expectIssue({ idle: baseEntry({ grounded: "true" }) }, "idle.grounded must be a boolean");
  });
});

describe("validateMotions — root_keep_xz", () => {
  it("passes root_keep_xz through", () => {
    const out = validateMotions(FILE, { idle: baseEntry({ root_keep_xz: true }) });
    expect(out.idle.root_keep_xz).toBe(true);
  });

  it("leaves root_keep_xz absent when the entry omits it", () => {
    const out = validateMotions(FILE, { idle: baseEntry({}) });
    expect(out.idle.root_keep_xz).toBeUndefined();
  });

  it("rejects a non-boolean root_keep_xz", () => {
    expectIssue({ idle: baseEntry({ root_keep_xz: "true" }) }, "root_keep_xz must be a boolean");
  });
});

describe("validateMotions — crossfade_loop", () => {
  it("passes crossfade_loop through when loop:true", () => {
    const entry = baseEntry({ loop: true, crossfade_loop: true });
    const out = validateMotions(FILE, { idle: entry });
    expect(out.idle.crossfade_loop).toBe(true);
  });

  it("rejects a non-boolean crossfade_loop", () => {
    expectIssue(
      { idle: baseEntry({ loop: true, crossfade_loop: "true" }) },
      "crossfade_loop must be a boolean",
    );
  });

  it("rejects crossfade_loop:true without loop:true", () => {
    expectIssue(
      { idle: baseEntry({ loop: false, crossfade_loop: true }) },
      "crossfade_loop:true requires loop:true",
    );
  });
});

describe("validateMotions — fade_ms", () => {
  it("rejects a non-integer", () => {
    expectIssue({ idle: baseEntry({ fade_ms: 100.5 }) }, "fade_ms must be an integer in [0, 5000]");
  });

  it("rejects a negative value", () => {
    expectIssue({ idle: baseEntry({ fade_ms: -1 }) }, "fade_ms must be an integer in [0, 5000]");
  });

  it("rejects a value above 5000", () => {
    expectIssue({ idle: baseEntry({ fade_ms: 5001 }) }, "fade_ms must be an integer in [0, 5000]");
  });

  it("accepts fade_ms on any entry, not just cycle motions", () => {
    const out = validateMotions(FILE, { idle: baseEntry({ fade_ms: 300 }) });
    expect(out.idle.fade_ms).toBe(300);
  });
});

describe("validateMotions — closeness_variants", () => {
  const idle = (closeness_variants: unknown, overrides: Record<string, unknown> = {}) => ({
    idle: baseEntry({
      variants: ["/motions/idle.vrma", "/motions/a.vrma"],
      closeness_variants,
      ...overrides,
    }),
  });

  it("keeps closer and distant pools on the idle entry", () => {
    const pools = {
      closer: ["/motions/b.vrma", "/motions/idle.vrma"],
      distant: ["/motions/idle.vrma", "/motions/a.vrma"],
    };
    expect(validateMotions(FILE, idle(pools)).idle?.closeness_variants).toEqual(pools);
  });

  it.each([
    ["an unknown key", idle({ neutral: ["/motions/idle.vrma"] }), 'key "neutral"'],
    ["a pool without the entry's vrma_path", idle({ closer: ["/motions/a.vrma"] }), "vrma_path"],
    ["an empty pool", idle({ closer: [] }), "non-empty"],
    ["a repeated path", idle({ closer: ["/motions/idle.vrma", "/motions/idle.vrma"] }), "unique"],
    ["a path that is not a .vrma", idle({ closer: ["/motions/idle.vrma", "x.png"] }), ".vrma"],
    [
      "an idle entry without variants",
      idle({ closer: ["/motions/idle.vrma"] }, { variants: undefined }),
      "requires variants",
    ],
    [
      "an entry other than idle",
      {
        idle: baseEntry(),
        wave: baseEntry({
          vrma_path: "/motions/wave.vrma",
          variants: ["/motions/wave.vrma", "/motions/a.vrma"],
          closeness_variants: { closer: ["/motions/wave.vrma"] },
        }),
      },
      "only on the idle entry",
    ],
  ])("rejects %s", (_name, raw, fragment) => {
    expectIssue(raw, fragment);
  });
});

describe("validateMotions — mood_variants", () => {
  const idle = (mood_variants: unknown, overrides: Record<string, unknown> = {}) => ({
    idle: baseEntry({
      variants: ["/motions/idle.vrma", "/motions/calm.vrma"],
      mood_variants,
      ...overrides,
    }),
  });

  it("keeps the Mood pools, including one without the entry's vrma_path", () => {
    const pools = {
      happy: ["/motions/happy.vrma", "/motions/idle.vrma"],
      sad: ["/motions/sad.vrma"],
    };
    expect(validateMotions(FILE, idle(pools)).idle?.mood_variants).toEqual(pools);
  });

  it.each([
    ["an unknown key", idle({ neutral: ["/motions/idle.vrma"] }), 'key "neutral"'],
    ["an empty pool", idle({ happy: [] }), "non-empty"],
    ["a repeated path", idle({ happy: ["/motions/idle.vrma", "/motions/idle.vrma"] }), "unique"],
    ["a path that is not a .vrma", idle({ happy: ["/motions/idle.vrma", "x.png"] }), ".vrma"],
    [
      "an idle entry without variants",
      idle({ happy: ["/motions/idle.vrma"] }, { variants: undefined }),
      "requires variants",
    ],
    [
      "an entry other than idle",
      {
        idle: baseEntry(),
        wave: baseEntry({
          vrma_path: "/motions/wave.vrma",
          variants: ["/motions/wave.vrma", "/motions/a.vrma"],
          mood_variants: { happy: ["/motions/wave.vrma"] },
        }),
      },
      "only on the idle entry",
    ],
  ])("rejects %s", (_name, raw, fragment) => {
    expectIssue(raw, fragment);
  });
});

describe("validateMotions — multiple issues accumulate", () => {
  it("reports issues for every offending entry, not just the first", () => {
    try {
      validateMotions(FILE, {
        idle: baseEntry({ kind: "bogus" }),
        drag: baseEntry({ loop: "yes" }),
      });
      expect.unreachable("validateMotions should have thrown");
    } catch (e) {
      const err = e as ConfigError;
      expect(err.issues.length).toBe(2);
      expect(err.issues.some((i) => i.startsWith("idle."))).toBe(true);
      expect(err.issues.some((i) => i.startsWith("drag."))).toBe(true);
    }
  });
});
