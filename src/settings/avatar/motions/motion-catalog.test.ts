import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { validateMotions } from "../../../config/validators/motions";
import type { Closeness, MotionRegistry } from "../../../contract/types";
import {
  agentTriggerableMotionIds,
  type IdleVariantPool,
  idleCatalog,
  type MotionCatalog,
  previewClips,
  projectMotionCatalog,
  type ResolvedClip,
} from "./motion-catalog";
import type { MotionSettings } from "./motion-settings";

const EMPTY: MotionSettings = {
  clipOverrides: {},
  addedVariants: {},
  disabledVariants: {},
  agentDisabled: [],
};

const BUILT_IN: MotionRegistry = {
  idle: {
    vrma_path: "/motions/calm.vrma",
    variants: ["/motions/calm.vrma", "/motions/idle_01.vrma"],
    closeness_variants: {
      closer: ["/motions/calm.vrma", "/motions/idle_14.vrma"],
      distant: ["/motions/calm.vrma"],
    },
    kind: "ambient",
    loop: true,
    priority: 10,
    interrupt_policy: "ignore",
  },
  happy: {
    vrma_path: "/motions/happy.vrma",
    grounded: true,
    kind: "oneshot",
    loop: false,
    priority: 70,
    interrupt_policy: "replace",
  },
  dance: {
    vrma_path: "/motions/dance_01.vrma",
    variants: ["/motions/dance_01.vrma", "/motions/dance_02.vrma"],
    variant_policy: "random",
    grounded: true,
    kind: "oneshot",
    loop: false,
    priority: 70,
    interrupt_policy: "replace",
  },
  peek: {
    vrma_path: "/motions/peek.vrma",
    kind: "state",
    loop: true,
    priority: 55,
    interrupt_policy: "replace",
    broker_publish: false,
  },
};

const WAVE: ResolvedClip = {
  clipId: "cli1",
  motionId: "wave",
  file: "/app/motions/cli1.vrma",
  url: "asset://cli1.vrma",
};
const SPIN: ResolvedClip = {
  clipId: "cli2",
  motionId: "spin",
  file: "/app/motions/cli2.vrma",
  url: "asset://cli2.vrma",
};
const CLASH: ResolvedClip = {
  clipId: "cli3",
  motionId: "happy",
  file: "/app/motions/cli3.vrma",
  url: "asset://cli3.vrma",
};

function project(clips: readonly ResolvedClip[], settings: Partial<MotionSettings>): MotionCatalog {
  return projectMotionCatalog(BUILT_IN, clips, { ...EMPTY, ...settings });
}

describe("projectMotionCatalog", () => {
  it("starts from a copy of the built-in registry, its agent ids and every built-in group", () => {
    const catalog = projectMotionCatalog(BUILT_IN, [], EMPTY);

    expect(catalog.registry).toEqual(BUILT_IN);
    expect(catalog.registry).not.toBe(BUILT_IN);
    expect(catalog.registry.idle).not.toBe(BUILT_IN.idle);
    expect(catalog.agentMotionIds).toEqual(["happy", "dance"]);
    expect(Object.keys(catalog.groups)).toEqual(["idle", "idle.closer", "idle.distant", "dance"]);
    expect(catalog.groups.idle).toEqual({
      entryId: "idle",
      members: [
        { ref: "/motions/calm.vrma", url: "/motions/calm.vrma", source: "builtin", on: true },
        { ref: "/motions/idle_01.vrma", url: "/motions/idle_01.vrma", source: "builtin", on: true },
      ],
    });
  });

  const RULES: Array<
    [string, readonly ResolvedClip[], Partial<MotionSettings>, (catalog: MotionCatalog) => void]
  > = [
    [
      "rule 2: adds a clip as a oneshot priority-70 agent motion and skips a built-in id clash",
      [WAVE, CLASH],
      {},
      (c) => {
        expect(c.registry.wave).toEqual({
          vrma_path: "asset://cli1.vrma",
          kind: "oneshot",
          loop: false,
          priority: 70,
          interrupt_policy: "replace",
        });
        expect(c.registry.happy?.vrma_path).toBe("/motions/happy.vrma");
        expect(c.agentMotionIds).toEqual(["happy", "dance", "wave"]);
      },
    ],
    [
      "rule 3: a clip override replaces a one-clip entry's clip and keeps every other field",
      [WAVE],
      { clipOverrides: { happy: "cli1" } },
      (c) => {
        expect(c.registry.happy).toEqual({
          vrma_path: "asset://cli1.vrma",
          default_vrma_path: "/motions/happy.vrma",
          grounded: true,
          kind: "oneshot",
          loop: false,
          priority: 70,
          interrupt_policy: "replace",
        });
      },
    ],
    [
      "rule 3: ignores an override on an entry with variants",
      [WAVE],
      { clipOverrides: { dance: "cli1" } },
      (c) => {
        expect(c.registry.dance?.vrma_path).toBe("/motions/dance_01.vrma");
        expect(c.registry.dance?.default_vrma_path).toBeUndefined();
      },
    ],
    [
      "rule 5: ignores an override naming a clip that is not in the library",
      [],
      { clipOverrides: { happy: "gone" } },
      (c) => {
        expect(c.registry.happy?.vrma_path).toBe("/motions/happy.vrma");
        expect(c.registry.happy?.default_vrma_path).toBeUndefined();
      },
    ],
    [
      "rule 4: a group lists built-in clips then added custom clips and plays only the on ones",
      [WAVE, SPIN],
      {
        addedVariants: { dance: ["cli1", "cli2", "gone"] },
        disabledVariants: { dance: ["/motions/dance_01.vrma", "cli2"] },
      },
      (c) => {
        expect(c.groups.dance).toEqual({
          entryId: "dance",
          members: [
            {
              ref: "/motions/dance_01.vrma",
              url: "/motions/dance_01.vrma",
              source: "builtin",
              on: false,
            },
            {
              ref: "/motions/dance_02.vrma",
              url: "/motions/dance_02.vrma",
              source: "builtin",
              on: true,
            },
            { ref: "cli1", url: "asset://cli1.vrma", source: "custom", on: true },
            { ref: "cli2", url: "asset://cli2.vrma", source: "custom", on: false },
          ],
        });
        expect(c.registry.dance?.variants).toEqual(["/motions/dance_02.vrma", "asset://cli1.vrma"]);
      },
    ],
    [
      "rule 4: idle's neutral and closeness groups write variants and closeness_variants",
      [WAVE],
      {
        addedVariants: { idle: ["cli1"], "idle.closer": ["cli1"], "idle.distant": ["cli1"] },
        disabledVariants: {
          idle: ["/motions/idle_01.vrma"],
          "idle.closer": ["/motions/calm.vrma"],
        },
      },
      (c) => {
        expect(c.groups.idle?.entryId).toBe("idle");
        expect(c.groups["idle.closer"]?.entryId).toBe("idle");
        expect(c.groups["idle.distant"]?.entryId).toBe("idle");
        expect(c.groups.idle?.members).toEqual([
          { ref: "/motions/calm.vrma", url: "/motions/calm.vrma", source: "builtin", on: true },
          {
            ref: "/motions/idle_01.vrma",
            url: "/motions/idle_01.vrma",
            source: "builtin",
            on: false,
          },
          { ref: "cli1", url: "asset://cli1.vrma", source: "custom", on: true },
        ]);
        expect(c.groups["idle.closer"]?.members).toEqual([
          {
            ref: "/motions/calm.vrma",
            url: "/motions/calm.vrma",
            source: "builtin",
            on: false,
          },
          {
            ref: "/motions/idle_14.vrma",
            url: "/motions/idle_14.vrma",
            source: "builtin",
            on: true,
          },
          { ref: "cli1", url: "asset://cli1.vrma", source: "custom", on: true },
        ]);
        expect(c.groups["idle.distant"]?.members).toEqual([
          { ref: "/motions/calm.vrma", url: "/motions/calm.vrma", source: "builtin", on: true },
          { ref: "cli1", url: "asset://cli1.vrma", source: "custom", on: true },
        ]);
        expect(c.registry.idle?.variants).toEqual(["/motions/calm.vrma", "asset://cli1.vrma"]);
        expect(c.registry.idle?.closeness_variants?.closer).toEqual([
          "/motions/idle_14.vrma",
          "asset://cli1.vrma",
        ]);
        expect(c.registry.idle?.closeness_variants?.distant).toEqual([
          "/motions/calm.vrma",
          "asset://cli1.vrma",
        ]);
      },
    ],
    [
      "rule 4: an idle group with every member off plays through its authored vrma_path",
      [WAVE],
      {
        addedVariants: { idle: ["cli1"] },
        disabledVariants: { idle: ["/motions/calm.vrma", "/motions/idle_01.vrma", "cli1"] },
      },
      (c) => {
        expect(c.registry.idle?.variants).toEqual([]);
        expect(c.registry.idle?.vrma_path).toBe("/motions/calm.vrma");
        expect(c.groups.idle?.members).toEqual([
          {
            ref: "/motions/calm.vrma",
            url: "/motions/calm.vrma",
            source: "builtin",
            on: false,
          },
          {
            ref: "/motions/idle_01.vrma",
            url: "/motions/idle_01.vrma",
            source: "builtin",
            on: false,
          },
          { ref: "cli1", url: "asset://cli1.vrma", source: "custom", on: false },
        ]);
      },
    ],
    [
      "rule 5: agent ids drop built-in motions and custom motions whose clip is switched off",
      [WAVE, SPIN],
      { agentDisabled: ["happy", "cli2", "gone"] },
      (c) => {
        expect(c.agentMotionIds).toEqual(["dance", "wave"]);
      },
    ],
    [
      "rule 5: a renamed clip stays keyed by its clipId for overrides and switches",
      [{ ...WAVE, motionId: "groove" }],
      { clipOverrides: { happy: "cli1" }, agentDisabled: ["cli1"] },
      (c) => {
        expect(c.registry.groove?.vrma_path).toBe("asset://cli1.vrma");
        expect(c.registry.wave).toBeUndefined();
        expect(c.registry.happy?.vrma_path).toBe("asset://cli1.vrma");
        expect(c.agentMotionIds).toEqual(["happy", "dance"]);
      },
    ],
    [
      "every lookup is an own-key lookup, so ids like constructor never hit Object.prototype",
      [
        {
          clipId: "cli9",
          motionId: "constructor",
          file: "/app/motions/cli9.vrma",
          url: "asset://cli9.vrma",
        },
      ],
      {
        clipOverrides: { constructor: "gone" },
        addedVariants: { constructor: ["cli9"] },
        disabledVariants: { constructor: ["/motions/dance_02.vrma"] },
        agentDisabled: ["toString"],
      },
      (c) => {
        expect(c.registry.constructor).toEqual({
          vrma_path: "asset://cli9.vrma",
          kind: "oneshot",
          loop: false,
          priority: 70,
          interrupt_policy: "replace",
        });
        expect(c.registry.dance?.variants).toEqual([
          "/motions/dance_01.vrma",
          "/motions/dance_02.vrma",
        ]);
        expect(c.agentMotionIds).toEqual(["happy", "dance", "constructor"]);
        expect(Object.hasOwn(c.groups, "constructor")).toBe(false);
      },
    ],
  ];

  it.each(RULES)("%s", (_name, clips, settings, check) => {
    check(project(clips, settings));
  });
});

describe("idleCatalog", () => {
  const POOL: IdleVariantPool = {
    vrma_path: "/motions/calm.vrma",
    variants: ["/motions/idle_01.vrma", "/motions/calm.vrma"],
    closeness_variants: {
      closer: ["/motions/idle_14.vrma", "/motions/calm.vrma"],
      distant: ["/motions/idle_10.vrma", "/motions/calm.vrma"],
    },
  };

  it.each<[Closeness, string[], string[]]>([
    ["neutral", ["/motions/idle_01.vrma", "/motions/calm.vrma"], ["/motions/calm.vrma"]],
    ["closer", ["/motions/idle_14.vrma", "/motions/calm.vrma"], ["/motions/calm.vrma"]],
    ["distant", ["/motions/idle_10.vrma", "/motions/calm.vrma"], ["/motions/calm.vrma"]],
  ])("returns the closeness pool when still and the entry's own clip while she speaks (%s)", (closeness, still, speaking) => {
    expect([idleCatalog(POOL, closeness, false), idleCatalog(POOL, closeness, true)]).toEqual([
      still,
      speaking,
    ]);
  });
});

describe("previewClips", () => {
  const catalog = projectMotionCatalog(BUILT_IN, [WAVE, SPIN], {
    ...EMPTY,
    clipOverrides: { happy: "cli1" },
    addedVariants: { idle: ["cli2"] },
  });

  it.each([
    ["a custom motion's own url", "spin", ["asset://cli2.vrma"]],
    [
      "a built-in one-clip entry's override and default clip",
      "happy",
      ["asset://cli1.vrma", "/motions/happy.vrma"],
    ],
    [
      "a built-in entry's groups including custom members",
      "idle",
      ["/motions/calm.vrma", "/motions/idle_01.vrma", "asset://cli2.vrma", "/motions/idle_14.vrma"],
    ],
    [
      "another built-in entry's own groups",
      "dance",
      ["/motions/dance_01.vrma", "/motions/dance_02.vrma"],
    ],
    ["an unknown id", "missing", []],
  ])("returns %s", (_name, id, expected) => {
    expect(previewClips(catalog, id)).toEqual(expected);
  });
});

describe("agentTriggerableMotionIds", () => {
  function motions(): MotionRegistry {
    return {
      idle: {
        vrma_path: "/motions/idle.vrma",
        kind: "ambient",
        loop: true,
        priority: 10,
        interrupt_policy: "ignore",
      },
      drag: {
        vrma_path: "/motions/drag.vrma",
        kind: "reactive",
        loop: false,
        priority: 50,
        interrupt_policy: "replace",
      },
      happy: {
        vrma_path: "/motions/happy.vrma",
        kind: "oneshot",
        loop: false,
        priority: 60,
        interrupt_policy: "replace",
      },
      sit: {
        vrma_path: "/motions/sit.vrma",
        kind: "oneshot",
        loop: false,
        priority: 60,
        interrupt_policy: "replace",
        broker_publish: false,
      },
      window_sit: {
        vrma_path: "/motions/sit_01.vrma",
        kind: "state",
        loop: true,
        priority: 55,
        interrupt_policy: "replace",
        broker_publish: false,
      },
    };
  }

  it("excludes reactive, ambient, and broker_publish:false motions", () => {
    const ids = agentTriggerableMotionIds(motions());
    expect(ids).not.toContain("drag");
    expect(ids).not.toContain("idle");
    expect(ids).not.toContain("sit");
    expect([...ids].sort()).toEqual(["happy"]);
  });

  it("excludes a kind:state motion solely via broker_publish:false (window_sit)", () => {
    const ids = agentTriggerableMotionIds(motions());
    expect(ids).not.toContain("window_sit");
  });

  it("returns an empty array for an empty registry", () => {
    expect(agentTriggerableMotionIds({})).toEqual([]);
  });

  it("derives from the shipped registry exactly the set docs/guide/motions.md publishes", () => {
    const m = JSON.parse(readFileSync(resolve(process.cwd(), "configs/motions.json"), "utf-8"));
    const motions = validateMotions("configs/motions.json", m);
    expect(agentTriggerableMotionIds(motions).sort()).toEqual([
      "dance",
      "embarrassed",
      "flustered",
      "happy",
      "laugh",
      "sheepish",
      "shy",
      "startled",
      "sulk",
    ]);
  });
});
