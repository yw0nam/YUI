/**
 * emotion-resolvability.test.ts — which emotion ids the loaded body can show.
 *
 * Pins neutral, candidate key existence, and unknown ids against the shipped registry.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { validateEmotionRegistry } from "../../config/validators/emotion-registry";
import type { EmotionRegistry } from "../../contract";
import { isEmotionResolvable } from "./emotion-resolvability";

const realRegistry: EmotionRegistry = validateEmotionRegistry(
  "emotion_registry.json",
  JSON.parse(readFileSync(resolve(process.cwd(), "configs/emotion_registry.json"), "utf-8")),
);

describe("isEmotionResolvable", () => {
  it.each([
    ["neutral", () => false, true],
    ["sleepy", (key: string) => key === "relaxed", true],
    ["thinking", (key: string) => key === "sad", false],
    ["curious", (key: string) => key === "happy", true],
    ["happy", (key: string) => key === "happy", true],
    ["bogus", () => true, false],
  ] as const)("reports %s resolvable=%s from the candidates whose keys all exist", (id, hasKey, expected) => {
    expect(isEmotionResolvable(id, realRegistry, hasKey)).toBe(expected);
  });

  it("treats every registry id as resolvable while no body is loaded", () => {
    expect(isEmotionResolvable("happy", realRegistry, undefined)).toBe(true);
    expect(isEmotionResolvable("bogus", realRegistry, undefined)).toBe(false);
  });
});
