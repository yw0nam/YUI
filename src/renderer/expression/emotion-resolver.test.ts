/**
 * emotion-resolver.test.ts
 *
 * Pins candidate resolution, fallback, variant selection and strength scaling.
 *
 * Conventions:
 *  - Synthetic registries for edge cases.
 *  - The validated configs/emotion_registry.json for the shipped chains and happy variants.
 *  - `hasExpression`, `warn` and `rng` are injected for determinism.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { validateEmotionRegistry } from "../../config/validators/emotion-registry";
import type { EmotionId, EmotionRegistry, ExpressStrength } from "../../contract";
import { createEmotionResolver } from "./emotion-resolver";

/** The shipped registry as the app loads it, with inferred blink modes filled. */
const realRegistry: EmotionRegistry = validateEmotionRegistry(
  "emotion_registry.json",
  JSON.parse(readFileSync(resolve(process.cwd(), "configs/emotion_registry.json"), "utf-8")),
);

// ─────────────────────────────────────────────────────────────────────────────
// §1  resolve() — defaults + clamp
// ─────────────────────────────────────────────────────────────────────────────

describe("resolve() — defaults and intensity clamp", () => {
  it("resolve({id:'happy'}) with rng 0 → base keys {happy:1}, blink allow, variant base, intensity 1, transition_ms 250", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => true,
      rng: () => 0,
    });
    const result = resolver.resolve({ id: "happy" });
    expect(result.id).toBe("happy");
    expect(result.keys).toEqual({ happy: 1 });
    expect(result.blink).toBe("allow");
    expect(result.variant).toBe("base");
    expect(result.intensity).toBe(1);
    expect(result.transition_ms).toBe(250);
  });

  it("intensity:0.5 and transition_ms:400 in signal are preserved and scale the non-lid keys", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => true,
      rng: () => 0,
    });
    const result = resolver.resolve({ id: "happy", intensity: 0.5, transition_ms: 400 });
    expect(result.intensity).toBe(0.5);
    expect(result.transition_ms).toBe(400);
    expect(result.keys).toEqual({ happy: 0.5 });
  });

  it("intensity:1.5 → clamped to 1 AND warn called once", () => {
    const warn = vi.fn();
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => true,
      warn,
    });
    const result = resolver.resolve({ id: "happy", intensity: 1.5 });
    expect(result.intensity).toBe(1);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("intensity:-0.2 → clamped to 0 AND warn called once", () => {
    const warn = vi.fn();
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => true,
      warn,
    });
    const result = resolver.resolve({ id: "happy", intensity: -0.2 });
    expect(result.intensity).toBe(0);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("transition_ms omitted → default 250", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => true,
    });
    const result = resolver.resolve({ id: "happy" });
    expect(result.transition_ms).toBe(250);
  });

  it("transition_ms:0 is valid and stays 0", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => true,
    });
    const result = resolver.resolve({ id: "happy", transition_ms: 0 });
    expect(result.transition_ms).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §1b strength — ExpressStrength maps to face intensity
// ─────────────────────────────────────────────────────────────────────────────

describe("resolve() — strength", () => {
  const resolveWith = (strength: ExpressStrength, warn = vi.fn()) =>
    createEmotionResolver(realRegistry, {
      hasExpression: () => true,
      warn,
      rng: () => 0,
    }).resolve({
      id: "happy",
      strength,
    });

  it.each<[ExpressStrength, number]>([
    ["low", 0.45],
    ["medium", 0.75],
    ["high", 1],
  ])("strength:%s shows the face at intensity %d", (strength, intensity) => {
    const warn = vi.fn();
    const result = resolveWith(strength, warn);
    expect(result.intensity).toBe(intensity);
    expect(warn).not.toHaveBeenCalled();
  });

  it("a strength outside the scale shows the face in full and warns once naming it", () => {
    const warn = vi.fn();
    const result = resolveWith("loud" as ExpressStrength, warn);
    expect(result.intensity).toBe(1);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain("loud");
  });

  it("a non-string strength shows the face in full and warns once", () => {
    const warn = vi.fn();
    const result = resolveWith(5 as unknown as ExpressStrength, warn);
    expect(result.intensity).toBe(1);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain("5");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §2  candidate fallback — the first candidate whose keys all exist
// ─────────────────────────────────────────────────────────────────────────────

describe("candidate fallback — existence-aware resolution", () => {
  it("embarrassed skips ex_blush and picks the first candidate whose keys all exist", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: (k) => k === "surprised",
    });
    const result = resolver.resolve({ id: "embarrassed" });
    expect(result.keys).toEqual({ surprised: 1 });
    expect(result.blink).toBe("allow");
    expect(result.variant).toBe("base");
  });

  it("embarrassed falls back to neutral when no candidate's keys all exist", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => false,
    });
    const result = resolver.resolve({ id: "embarrassed" });
    expect(result.keys).toEqual({ neutral: 1 });
    expect(result.blink).toBe("allow");
    expect(result.variant).toBe("base");
  });

  it("a multi-key candidate is skipped when any of its keys is missing", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: (k) => k === "relaxed",
    });
    const result = resolver.resolve({ id: "sleepy" });
    expect(result.keys).toEqual({ relaxed: 1 });
    expect(result.blink).toBe("allow");
  });

  it("sleepy picks the blended floor candidate when relaxed and blink exist", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: (k) => k === "relaxed" || k === "blink",
    });
    const result = resolver.resolve({ id: "sleepy" });
    expect(result.keys).toEqual({ relaxed: 0.4, blink: 0.5 });
    expect(result.blink).toBe("floor");
  });

  it("thinking picks the blended floor candidate when sad and blink exist", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: (k) => k === "sad" || k === "blink",
    });
    const result = resolver.resolve({ id: "thinking" });
    expect(result.keys).toEqual({ sad: 0.25, blink: 0.2 });
    expect(result.blink).toBe("floor");
  });

  it("curious picks the two-key candidate when surprised and happy exist", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: (k) => k === "surprised" || k === "happy",
    });
    const result = resolver.resolve({ id: "curious" });
    expect(result.keys).toEqual({ surprised: 0.45, happy: 0.25 });
  });

  it("curious falls to its happy candidate when surprised is missing", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: (k) => k === "happy",
    });
    const result = resolver.resolve({ id: "curious" });
    expect(result.keys).toEqual({ happy: 0.35 });
  });

  it("happy with all expressions present and rng 0 → base keys {happy:1}", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => true,
      rng: () => 0,
    });
    const result = resolver.resolve({ id: "happy" });
    expect(result.keys).toEqual({ happy: 1 });
  });

  it("default predicate (no opts) behaves as ()=>true: resolve({id:'thinking'}) → ex_thinking", () => {
    const resolver = createEmotionResolver(realRegistry);
    const result = resolver.resolve({ id: "thinking" });
    expect(result.keys).toEqual({ ex_thinking: 1 });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §2b variants — random selection, availability, pins, lid scaling
// ─────────────────────────────────────────────────────────────────────────────

describe("resolve() — variants", () => {
  it.each([
    { rng: 0, variant: "base", keys: { happy: 1 }, blink: "allow" },
    { rng: 0.25, variant: 0, keys: { happy: 0.6, blink: 1 }, blink: "suppress" },
    { rng: 0.5, variant: 1, keys: { blinkLeft: 1, happy: 0.45 }, blink: "suppress" },
    { rng: 0.75, variant: 2, keys: { blinkRight: 1, happy: 0.45 }, blink: "suppress" },
  ])("rng $rng picks variant $variant from the base and every available variant", ({
    rng,
    variant,
    keys,
    blink,
  }) => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => true,
      rng: () => rng,
    });
    const result = resolver.resolve({ id: "happy" });
    expect(result.keys).toEqual(keys);
    expect(result.variant).toBe(variant);
    expect(result.blink).toBe(blink);
  });

  it("excludes a variant whose keys are not all on the model", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: (k) => k !== "blinkLeft",
      rng: () => 0.5,
    });
    const result = resolver.resolve({ id: "happy" });
    expect(result.keys).toEqual({ happy: 0.6, blink: 1 });
    expect(result.variant).toBe(0);
  });

  it("sleepy variant 0 resolves the drowsy blend with floor blink when its keys exist", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => true,
    });
    const result = resolver.resolve({ id: "sleepy", variant: 0 });
    expect(result.keys).toEqual({ sad: 0.22, happy: 0.15, blink: 0.36 });
    expect(result.blink).toBe("floor");
    expect(result.variant).toBe(0);
  });

  it.each([
    "sad",
    "happy",
  ] as const)("sleepy variant 0 resolves when sad and happy exist, and falls back to the base when %s is missing", (missing) => {
    const resolveWith = (hasExpression: (key: string) => boolean) =>
      createEmotionResolver(realRegistry, { hasExpression }).resolve({
        id: "sleepy",
        variant: 0,
      });
    const full = resolveWith(() => true);
    const missingOne = resolveWith((key) => key !== missing);
    expect([
      [full.variant, full.blink, full.keys],
      [missingOne.variant, missingOne.blink, missingOne.keys],
    ]).toEqual([
      [0, "floor", { sad: 0.22, happy: 0.15, blink: 0.36 }],
      ["base", "allow", { ex_sleepy: 1 }],
    ]);
  });

  it("unqualified sleepy picks the base at rng 0 and variant 0 at rng 0.99", () => {
    const resolveAt = (rng: number) =>
      createEmotionResolver(realRegistry, {
        hasExpression: () => true,
        rng: () => rng,
      }).resolve({ id: "sleepy" });
    const base = resolveAt(0);
    const variant = resolveAt(0.99);
    expect([
      [base.variant, base.keys],
      [variant.variant, variant.keys],
    ]).toEqual([
      ["base", { ex_sleepy: 1 }],
      [0, { sad: 0.22, happy: 0.15, blink: 0.36 }],
    ]);
  });

  it("keeps the original variant index when an earlier variant is unavailable", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: (k) => k !== "blink",
    });
    const result = resolver.resolve({ id: "happy", variant: 2 });
    expect(result.keys).toEqual({ blinkRight: 1, happy: 0.45 });
    expect(result.variant).toBe(2);
  });

  it("a requested base ignores the available variants", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => true,
      rng: () => 0.75,
    });
    const result = resolver.resolve({ id: "happy", variant: "base" });
    expect(result.keys).toEqual({ happy: 1 });
    expect(result.variant).toBe("base");
    expect(result.blink).toBe("allow");
  });

  it("a requested variant index that is unavailable falls back to the base", () => {
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: (k) => k !== "blinkLeft",
    });
    const result = resolver.resolve({ id: "happy", variant: 1 });
    expect(result.keys).toEqual({ happy: 1 });
    expect(result.variant).toBe("base");
  });

  it.each([
    {
      label: "strength low on a closed smile",
      signal: { id: "happy", strength: "low", variant: 0 } as const,
      expectedLid: "blink",
      lidKey: "blink",
      happy: 0.27,
      intensity: 0.45,
    },
    {
      label: "intensity 0.5 on a wink",
      signal: { id: "happy", intensity: 0.5, variant: 1 } as const,
      expectedLid: "blinkLeft",
      lidKey: "blinkLeft",
      happy: 0.225,
      intensity: 0.5,
    },
  ])("$label scales the non-lid keys and leaves the lid key at full weight", (row) => {
    const resolver = createEmotionResolver(realRegistry, { hasExpression: () => true });
    const result = resolver.resolve(row.signal);
    expect(result.intensity).toBe(row.intensity);
    expect(result.keys?.[row.lidKey]).toBe(1);
    expect(result.keys?.happy).toBeCloseTo(row.happy, 6);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// §3  edge cases
// ─────────────────────────────────────────────────────────────────────────────

describe("edge cases", () => {
  it("an entry with no matching candidate returns neutral synchronously", () => {
    const emptyRegistry: EmotionRegistry = {
      sad: { candidates: [{ keys: { missing: 1 }, blink: "allow" }] },
    };
    const resolver = createEmotionResolver(emptyRegistry, {
      hasExpression: () => false,
    });
    const result = resolver.resolve({ id: "sad" });
    expect(result.keys).toEqual({ neutral: 1 });
    expect(result.blink).toBe("allow");
    expect(result.variant).toBe("base");
  });

  it("unregistered id with hasExpression:()=>false → neutral keys AND warn called once", () => {
    const warn = vi.fn();
    const resolver = createEmotionResolver(realRegistry, {
      hasExpression: () => false,
      warn,
    });
    const result = resolver.resolve({ id: "bogus" as EmotionId });
    expect(result.keys).toEqual({ neutral: 1 });
    expect(result.blink).toBe("allow");
    expect(result.variant).toBe("base");
    expect(warn).toHaveBeenCalledOnce();
  });
});
