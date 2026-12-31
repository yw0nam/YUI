import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { EmotionRegistry } from "../../contract";
import { EMOTION_IDS, validateEmotionRegistry } from "./emotion-registry";
import { ConfigError } from "./shared";

const FILE = "emotion_registry.json";

/** Validates and asserts the input was accepted before returning its output. */
function valid(raw: unknown): EmotionRegistry {
  let out: EmotionRegistry | undefined;
  expect(() => {
    out = validateEmotionRegistry(FILE, raw);
  }).not.toThrow();
  return out!;
}

function expectIssue(raw: unknown, fragment: string): void {
  let error: unknown;
  try {
    validateEmotionRegistry(FILE, raw);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ConfigError);
  const err = error as ConfigError;
  expect(err.file).toBe(FILE);
  expect(
    err.issues.some((i) => i.includes(fragment)),
    err.issues.join("; "),
  ).toBe(true);
}

describe("validateEmotionRegistry — happy path", () => {
  it("accepts a single valid entry and fills its blink mode", () => {
    const out = valid({
      neutral: { candidates: [{ keys: { neutral: 1 } }] },
    });
    expect(out).toEqual({
      neutral: { candidates: [{ keys: { neutral: 1 }, blink: "allow" }] },
    });
  });

  it("accepts all 10 enum emotion ids", () => {
    const raw = Object.fromEntries(
      [...EMOTION_IDS].map((id) => [id, { candidates: [{ keys: { [id]: 1 } }] }]),
    );
    const out = valid(raw);
    expect(Object.keys(out)).toHaveLength(EMOTION_IDS.size);
  });

  it("accepts an empty registry (no minimum-entries requirement)", () => {
    const out = validateEmotionRegistry(FILE, {});
    expect(out).toEqual({});
  });
});

describe("validateEmotionRegistry — top-level shape", () => {
  it("rejects non-object raw", () => {
    expectIssue([], "not an object");
    expectIssue("x", "not an object");
    expectIssue(null, "not an object");
  });
});

describe("validateEmotionRegistry — key/entry validation", () => {
  it("rejects an id outside the emotion enum", () => {
    expectIssue({ bogus: { candidates: [{ keys: { x: 1 } }] } }, "bogus: not a known emotion id");
  });

  it("rejects a non-object entry", () => {
    expectIssue({ happy: "not-an-object" }, "happy: entry is not an object");
  });

  it("rejects the legacy vrm_expression and fallback fields", () => {
    expectIssue(
      { happy: { vrm_expression: "happy", fallback: "neutral" } },
      "happy.vrm_expression: unknown field",
    );
    expectIssue(
      { happy: { vrm_expression: "happy", fallback: "neutral" } },
      "happy.fallback: unknown field",
    );
  });

  it("rejects an unknown field on an entry", () => {
    expectIssue(
      { happy: { candidates: [{ keys: { happy: 1 } }], extra: true } },
      "happy.extra: unknown field",
    );
  });

  it("rejects an unknown field on a candidate", () => {
    expectIssue(
      { happy: { candidates: [{ keys: { happy: 1 }, weight: 1 }] } },
      "happy.candidates[0].weight: unknown field",
    );
  });

  it("rejects an empty candidate list, an empty variant list and empty keys", () => {
    expectIssue({ happy: { candidates: [] } }, "happy.candidates must be a non-empty array");
    expectIssue(
      { happy: { candidates: [{ keys: { happy: 1 } }], variants: [] } },
      "happy.variants must be a non-empty array",
    );
    expectIssue(
      { happy: { candidates: [{ keys: {} }] } },
      "happy.candidates[0].keys must be a non-empty object",
    );
  });

  it.each([0, -0.1, 1.01, "0.5", Number.NaN])("rejects weight %s outside (0, 1]", (weight) => {
    expectIssue(
      { happy: { candidates: [{ keys: { happy: weight } }] } },
      "happy.candidates[0].keys.happy must be a number in (0, 1]",
    );
  });

  it.each([
    "aa",
    "ih",
    "ou",
    "ee",
    "oh",
    "lookUp",
    "lookDown",
    "lookLeft",
    "lookRight",
  ])("rejects the mouth or lookAt preset key %s", (key) => {
    expectIssue(
      { happy: { candidates: [{ keys: { [key]: 1 } }] } },
      `happy.candidates[0].keys.${key} is a mouth or lookAt preset`,
    );
  });

  it("rejects a blink mode outside the scale", () => {
    expectIssue(
      { happy: { candidates: [{ keys: { happy: 1 }, blink: "wink" }] } },
      "happy.candidates[0].blink must be allow, floor or suppress",
    );
  });

  it("rejects allow with a lid key, floor with a lid weight 0.85 or over, and floor without a lid key", () => {
    expectIssue(
      { happy: { candidates: [{ keys: { blink: 0.5 }, blink: "allow" }] } },
      'happy.candidates[0].blink "allow" cannot carry a lid key',
    );
    expectIssue(
      { happy: { candidates: [{ keys: { blink: 0.85 }, blink: "floor" }] } },
      'happy.candidates[0].blink "floor" requires a lid weight below 0.85',
    );
    expectIssue(
      { happy: { candidates: [{ keys: { relaxed: 1 }, blink: "floor" }] } },
      'happy.candidates[0].blink "floor" requires a lid key',
    );
  });

  it.each([
    { keys: { happy: 1 }, blink: "allow" },
    { keys: { relaxed: 0.4, blink: 0.5 }, blink: "floor" },
    { keys: { blink: 0.85 }, blink: "suppress" },
    { keys: { blinkLeft: 0.85 }, blink: "suppress" },
    { keys: { blinkRight: 1 }, blink: "suppress" },
  ])("fills an omitted blink mode from the lid weights: $keys → $blink", ({ keys, blink }) => {
    const out = valid({ happy: { candidates: [{ keys }] } });
    expect(out.happy?.candidates[0]?.blink).toBe(blink);
  });

  it("accumulates issues across multiple bad entries", () => {
    let error: unknown;
    try {
      validateEmotionRegistry(FILE, {
        bogus: { candidates: [] },
        happy: { candidates: [] },
      });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).issues).toEqual([
      "bogus: not a known emotion id",
      "happy.candidates must be a non-empty array",
    ]);
  });
});

describe("configs/emotion_registry.json — the shipped registry", () => {
  const shipped = validateEmotionRegistry(
    FILE,
    JSON.parse(readFileSync(resolve(process.cwd(), "configs", FILE), "utf-8")),
  );

  it("covers exactly the emotion enum", () => {
    expect(Object.keys(shipped).sort()).toEqual([...EMOTION_IDS].sort());
  });

  it("gives every candidate a filled blink mode and non-empty keys", () => {
    for (const entry of Object.values(shipped)) {
      expect(entry?.candidates).toBeDefined();
      for (const candidate of [...entry!.candidates, ...(entry!.variants ?? [])]) {
        expect(candidate.blink).toMatch(/^(allow|floor|suppress)$/);
        expect(Object.keys(candidate.keys).length).toBeGreaterThan(0);
      }
    }
  });

  it("matches the shipped candidate chains and variants", () => {
    expect(shipped).toEqual({
      neutral: { candidates: [{ keys: { neutral: 1 }, blink: "allow" }] },
      happy: {
        candidates: [{ keys: { happy: 1 }, blink: "allow" }],
        variants: [
          { keys: { happy: 0.6, blink: 1 }, blink: "suppress" },
          { keys: { blinkLeft: 1, happy: 0.45 }, blink: "suppress" },
          { keys: { blinkRight: 1, happy: 0.45 }, blink: "suppress" },
        ],
      },
      angry: { candidates: [{ keys: { angry: 1 }, blink: "allow" }] },
      sad: { candidates: [{ keys: { sad: 1 }, blink: "allow" }] },
      relaxed: { candidates: [{ keys: { relaxed: 1 }, blink: "allow" }] },
      surprised: { candidates: [{ keys: { surprised: 1 }, blink: "allow" }] },
      thinking: {
        candidates: [
          { keys: { ex_thinking: 1 }, blink: "allow" },
          { keys: { sad: 0.25, blink: 0.2 }, blink: "floor" },
          { keys: { relaxed: 1 }, blink: "allow" },
        ],
      },
      curious: {
        candidates: [
          { keys: { ex_curious: 1 }, blink: "allow" },
          { keys: { surprised: 0.45, happy: 0.25 }, blink: "allow" },
          { keys: { happy: 0.35 }, blink: "allow" },
        ],
      },
      sleepy: {
        candidates: [
          { keys: { ex_sleepy: 1 }, blink: "allow" },
          { keys: { relaxed: 0.4, blink: 0.5 }, blink: "floor" },
          { keys: { relaxed: 1 }, blink: "allow" },
        ],
        variants: [{ keys: { sad: 0.22, happy: 0.15, blink: 0.36 }, blink: "floor" }],
      },
      embarrassed: {
        candidates: [
          { keys: { ex_blush: 1 }, blink: "allow" },
          { keys: { sad: 0.3, happy: 0.35 }, blink: "allow" },
          { keys: { surprised: 1 }, blink: "allow" },
        ],
      },
    });
  });
});
