/** Validates the emotion registry against the emotion enum. */
import {
  BLINK_MODES,
  type BlinkMode,
  type EmotionCandidate,
  type EmotionId,
  type EmotionRegistry,
  type EmotionRegistryEntry,
  LID_EXPRESSION_KEYS,
} from "../../contract";
import { assertValid, ConfigError, isObject } from "./shared";

/** 10 emotion enum values. Registry keys are limited to this set (typo keys fail-loud). */
export const EMOTION_IDS: ReadonlySet<EmotionId> = new Set<EmotionId>([
  "neutral",
  "happy",
  "angry",
  "sad",
  "relaxed",
  "surprised",
  "thinking",
  "curious",
  "sleepy",
  "embarrassed",
]);

/** Lid weight at or above which an omitted blink mode suppresses ambient blink. */
const LID_SUPPRESS_WEIGHT = 0.85;

/** Mouth and gaze presets reserved for lip sync and gaze. */
const RESERVED_KEYS: ReadonlySet<string> = new Set([
  "aa",
  "ih",
  "ou",
  "ee",
  "oh",
  "lookUp",
  "lookDown",
  "lookLeft",
  "lookRight",
]);

function validateCandidate(raw: unknown, path: string, issues: string[]): EmotionCandidate | null {
  if (!isObject(raw)) {
    issues.push(`${path}: candidate is not an object`);
    return null;
  }
  let ok = true;
  for (const field of Object.keys(raw)) {
    if (field !== "keys" && field !== "blink") {
      issues.push(`${path}.${field}: unknown field`);
      ok = false;
    }
  }

  const keys: Record<string, number> = {};
  if (!isObject(raw.keys) || Object.keys(raw.keys).length === 0) {
    issues.push(`${path}.keys must be a non-empty object`);
    ok = false;
  } else {
    for (const [key, weight] of Object.entries(raw.keys)) {
      if (RESERVED_KEYS.has(key)) {
        issues.push(`${path}.keys.${key} is a mouth or lookAt preset`);
        ok = false;
      }
      if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0 || weight > 1) {
        issues.push(`${path}.keys.${key} must be a number in (0, 1]`);
        ok = false;
      } else {
        keys[key] = weight;
      }
    }
  }

  let blink: BlinkMode | undefined;
  if (raw.blink !== undefined) {
    if (typeof raw.blink !== "string" || !(BLINK_MODES as readonly string[]).includes(raw.blink)) {
      issues.push(`${path}.blink must be allow, floor or suppress`);
      ok = false;
    } else {
      blink = raw.blink as BlinkMode;
    }
  }
  if (!ok) return null;

  const lidWeights = LID_EXPRESSION_KEYS.flatMap((key) =>
    keys[key] === undefined ? [] : [keys[key]],
  );
  if (blink === undefined) {
    if (lidWeights.some((weight) => weight >= LID_SUPPRESS_WEIGHT)) blink = "suppress";
    else if (lidWeights.length > 0) blink = "floor";
    else blink = "allow";
  } else if (blink === "allow" && lidWeights.length > 0) {
    issues.push(`${path}.blink "allow" cannot carry a lid key`);
    return null;
  } else if (blink === "floor") {
    if (lidWeights.length === 0) {
      issues.push(`${path}.blink "floor" requires a lid key`);
      return null;
    }
    if (lidWeights.some((weight) => weight >= LID_SUPPRESS_WEIGHT)) {
      issues.push(`${path}.blink "floor" requires a lid weight below 0.85`);
      return null;
    }
  }
  return { keys, blink };
}

function validateCandidateList(
  raw: unknown,
  path: string,
  issues: string[],
): EmotionCandidate[] | null {
  if (!Array.isArray(raw) || raw.length === 0) {
    issues.push(`${path} must be a non-empty array`);
    return null;
  }
  let ok = true;
  const out: EmotionCandidate[] = [];
  raw.forEach((candidateRaw, index) => {
    const candidate = validateCandidate(candidateRaw, `${path}[${index}]`, issues);
    if (candidate) out.push(candidate);
    else ok = false;
  });
  return ok ? out : null;
}

export function validateEmotionRegistry(file: string, raw: unknown): EmotionRegistry {
  if (!isObject(raw)) throw new ConfigError(file, ["not an object"]);
  const issues: string[] = [];
  const out: EmotionRegistry = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (!EMOTION_IDS.has(id as EmotionId)) {
      issues.push(`${id}: not a known emotion id`);
      continue;
    }
    if (!isObject(entry)) {
      issues.push(`${id}: entry is not an object`);
      continue;
    }
    for (const field of Object.keys(entry)) {
      if (field !== "candidates" && field !== "variants") {
        issues.push(`${id}.${field}: unknown field`);
      }
    }
    const candidates = validateCandidateList(entry.candidates, `${id}.candidates`, issues);
    const variants =
      entry.variants === undefined
        ? undefined
        : validateCandidateList(entry.variants, `${id}.variants`, issues);
    if (!candidates || (entry.variants !== undefined && !variants)) continue;
    const validated: EmotionRegistryEntry = variants ? { candidates, variants } : { candidates };
    out[id as EmotionId] = validated;
  }
  assertValid(file, issues);
  return out;
}
