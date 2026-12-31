/** Tap regions and touch cues. */
import {
  CLOSENESS_OVERRIDES,
  REACTION_MARK_IDS,
  type ReactionMarkId,
} from "../../../contract/types";
import { isObject } from "../shared";
import { cue, int, nonNegative, num, rejectUnknownKeys, type SectionContext, str } from "./helpers";
import type { TapConfig } from "./types";

/** Tap regions, in the order their issues are reported. */
const TAP_REGIONS = ["head", "chest", "hips"] as const;

const isReactionMarkId = (value: unknown): value is ReactionMarkId =>
  typeof value === "string" && (REACTION_MARK_IDS as readonly string[]).includes(value);

// tap — region reactions and the touch speech candidates.
export function validateTap(raw: Record<string, unknown>, ctx: SectionContext): Partial<TapConfig> {
  const { issues } = ctx;
  const tap: Partial<TapConfig> = {};
  const rawTap = raw.tap;
  if (!isObject(rawTap)) {
    issues.push(`tap must be an object (got: ${JSON.stringify(rawTap)})`);
  } else {
    tap.spam_count = int(issues, rawTap, "tap", "spam_count", (v) => v >= 2, "an integer >= 2");
    tap.spam_window_ms = int(
      issues,
      rawTap,
      "tap",
      "spam_window_ms",
      (v) => v >= 1 && v <= 60_000,
      "an integer in [1, 60000]",
    );
    tap.region_radius_frac = num(
      issues,
      rawTap,
      "tap",
      "region_radius_frac",
      (v) => v > 0 && v <= 1,
      "a finite number in (0, 1]",
    );
    tap.touch_cue_cooldown_ms = int(
      issues,
      rawTap,
      "tap",
      "touch_cue_cooldown_ms",
      nonNegative,
      "an integer >= 0",
    );
    tap.touch_emotion_hold_ms = int(
      issues,
      rawTap,
      "tap",
      "touch_emotion_hold_ms",
      (v) => v >= 1,
      "an integer >= 1",
    );
    tap.pat_hold_ms = int(issues, rawTap, "tap", "pat_hold_ms", (v) => v >= 1, "an integer >= 1");

    const rawRegionMotions = rawTap.region_motions;
    if (!isObject(rawRegionMotions)) {
      issues.push(
        `tap.region_motions must be an object (got: ${JSON.stringify(rawRegionMotions)})`,
      );
    } else {
      rejectUnknownKeys(issues, rawRegionMotions, TAP_REGIONS, "tap.region_motions");
      const motions: Partial<TapConfig["region_motions"]> = {};
      for (const region of TAP_REGIONS) {
        motions[region] = str(issues, rawRegionMotions, "tap.region_motions", region);
      }
      tap.region_motions = motions as TapConfig["region_motions"];
    }

    // closeness_motions — optional; a motion id left out plays as it is at every closeness.
    const rawClosenessMotions = rawTap.closeness_motions;
    if (rawClosenessMotions !== undefined) {
      if (!isObject(rawClosenessMotions)) {
        issues.push(
          `tap.closeness_motions must be an object (got: ${JSON.stringify(rawClosenessMotions)})`,
        );
      } else {
        const byMotion: NonNullable<TapConfig["closeness_motions"]> = {};
        for (const [motionId, raw] of Object.entries(rawClosenessMotions)) {
          const path = `tap.closeness_motions.${motionId}`;
          if (!isObject(raw)) {
            issues.push(`${path} must be an object (got: ${JSON.stringify(raw)})`);
            continue;
          }
          rejectUnknownKeys(issues, raw, CLOSENESS_OVERRIDES, path);
          const targets: { closer?: string; distant?: string } = {};
          for (const key of CLOSENESS_OVERRIDES) {
            if (raw[key] !== undefined) targets[key] = str(issues, raw, path, key);
          }
          byMotion[motionId] = targets;
        }
        tap.closeness_motions = byMotion;
      }
    }

    const rawBoredCue = rawTap.bored_cue;
    if (!isObject(rawBoredCue)) {
      issues.push(`tap.bored_cue must be an object (got: ${JSON.stringify(rawBoredCue)})`);
    } else {
      tap.bored_cue = cue(issues, rawBoredCue, "tap.bored_cue");
    }

    // region_emotions — optional; a region left out keeps the motion alone.
    const rawRegionEmotions = rawTap.region_emotions;
    if (rawRegionEmotions !== undefined) {
      if (!isObject(rawRegionEmotions)) {
        issues.push(
          `tap.region_emotions must be an object (got: ${JSON.stringify(rawRegionEmotions)})`,
        );
      } else {
        rejectUnknownKeys(issues, rawRegionEmotions, TAP_REGIONS, "tap.region_emotions");
        const emotions: NonNullable<TapConfig["region_emotions"]> = {};
        for (const region of TAP_REGIONS) {
          if (rawRegionEmotions[region] === undefined) continue;
          emotions[region] = str(issues, rawRegionEmotions, "tap.region_emotions", region);
        }
        tap.region_emotions = emotions;
      }
    }

    // closeness_emotions — optional; a region or closeness left out falls back to region_emotions.
    const rawClosenessEmotions = rawTap.closeness_emotions;
    if (rawClosenessEmotions !== undefined) {
      if (!isObject(rawClosenessEmotions)) {
        issues.push(
          `tap.closeness_emotions must be an object (got: ${JSON.stringify(rawClosenessEmotions)})`,
        );
      } else {
        rejectUnknownKeys(issues, rawClosenessEmotions, TAP_REGIONS, "tap.closeness_emotions");
        const byRegion: NonNullable<TapConfig["closeness_emotions"]> = {};
        for (const region of TAP_REGIONS) {
          const entry = rawClosenessEmotions[region];
          if (entry === undefined) continue;
          const path = `tap.closeness_emotions.${region}`;
          if (!isObject(entry)) {
            issues.push(`${path} must be an object (got: ${JSON.stringify(entry)})`);
            continue;
          }
          rejectUnknownKeys(issues, entry, CLOSENESS_OVERRIDES, path);
          const targets: { closer?: string; distant?: string } = {};
          for (const key of CLOSENESS_OVERRIDES) {
            if (entry[key] !== undefined) targets[key] = str(issues, entry, path, key);
          }
          byRegion[region] = targets;
        }
        tap.closeness_emotions = byRegion;
      }
    }

    // region_marks — optional; a region left out shows no mark.
    const rawRegionMarks = rawTap.region_marks;
    if (rawRegionMarks !== undefined) {
      if (!isObject(rawRegionMarks)) {
        issues.push(`tap.region_marks must be an object (got: ${JSON.stringify(rawRegionMarks)})`);
      } else {
        rejectUnknownKeys(issues, rawRegionMarks, TAP_REGIONS, "tap.region_marks");
        const marks: NonNullable<TapConfig["region_marks"]> = {};
        for (const region of TAP_REGIONS) {
          const value = rawRegionMarks[region];
          if (value === undefined) continue;
          if (!isReactionMarkId(value)) {
            issues.push(
              `tap.region_marks.${region} must be a valid reaction mark id (got: ${JSON.stringify(value)})`,
            );
            continue;
          }
          marks[region] = value;
        }
        tap.region_marks = marks;
      }
    }

    // closeness_marks — optional; a region or closeness left out falls back to region_marks.
    const rawClosenessMarks = rawTap.closeness_marks;
    if (rawClosenessMarks !== undefined) {
      if (!isObject(rawClosenessMarks)) {
        issues.push(
          `tap.closeness_marks must be an object (got: ${JSON.stringify(rawClosenessMarks)})`,
        );
      } else {
        rejectUnknownKeys(issues, rawClosenessMarks, TAP_REGIONS, "tap.closeness_marks");
        const byRegion: NonNullable<TapConfig["closeness_marks"]> = {};
        for (const region of TAP_REGIONS) {
          const entry = rawClosenessMarks[region];
          if (entry === undefined) continue;
          const path = `tap.closeness_marks.${region}`;
          if (!isObject(entry)) {
            issues.push(`${path} must be an object (got: ${JSON.stringify(entry)})`);
            continue;
          }
          rejectUnknownKeys(issues, entry, CLOSENESS_OVERRIDES, path);
          const targets: { closer?: ReactionMarkId; distant?: ReactionMarkId } = {};
          for (const key of CLOSENESS_OVERRIDES) {
            const value = entry[key];
            if (value === undefined) continue;
            if (!isReactionMarkId(value)) {
              issues.push(
                `${path}.${key} must be a valid reaction mark id (got: ${JSON.stringify(value)})`,
              );
              continue;
            }
            targets[key] = value;
          }
          byRegion[region] = targets;
        }
        tap.closeness_marks = byRegion;
      }
    }

    // spam_mark — optional; absent → a spam streak shows no mark.
    const rawSpamMark = rawTap.spam_mark;
    if (rawSpamMark !== undefined) {
      if (!isReactionMarkId(rawSpamMark)) {
        issues.push(
          `tap.spam_mark must be a valid reaction mark id (got: ${JSON.stringify(rawSpamMark)})`,
        );
      } else {
        tap.spam_mark = rawSpamMark;
      }
    }

    // region_cues — optional; a region left out offers no touch speech candidate.
    const rawRegionCues = rawTap.region_cues;
    if (rawRegionCues !== undefined) {
      if (!isObject(rawRegionCues)) {
        issues.push(`tap.region_cues must be an object (got: ${JSON.stringify(rawRegionCues)})`);
      } else {
        rejectUnknownKeys(issues, rawRegionCues, TAP_REGIONS, "tap.region_cues");
        const cues: NonNullable<TapConfig["region_cues"]> = {};
        for (const region of TAP_REGIONS) {
          const entry = rawRegionCues[region];
          if (entry === undefined) continue;
          if (!isObject(entry)) {
            issues.push(
              `tap.region_cues.${region} must be an object (got: ${JSON.stringify(entry)})`,
            );
            continue;
          }
          cues[region] = cue(issues, entry, `tap.region_cues.${region}`);
        }
        tap.region_cues = cues;
      }
    }
  }
  return tap;
}
