/** Turns taps on the character into bus envelopes. */
import type { TapConfig } from "../../../config/validators/avatar/types";
import type { Closeness, ReactionMarkId, SignalGroup } from "../../../contract";
import { createLogger } from "../../../logger";
import {
  type CssPoint,
  classifyTapRegion,
  type TapRegion,
  type TapRegionBones,
} from "../../../renderer/geometry/hit/tap-region";
import type { EventBus } from "../../core/event-bus";

const log = createLogger("tap-source");

export interface TapPoints extends TapRegionBones {
  charHpx: number;
}

export interface TapSource {
  handleClick(pos: CssPoint): void;
  /** True when a press at `pos` lands on the head region — arms the pat gesture. */
  isHeadPoint(pos: CssPoint): boolean;
  handlePatStart(): void;
  /** Pat released — ends the reaction and offers the release speech cue. */
  handlePatEnd(): void;
  /** Pat interrupted by teardown — ends the reaction without a speech cue. */
  handlePatAbort(): void;
}

interface TapSourceDeps {
  bus: Pick<EventBus, "push">;
  renderer: {
    getTapPoints(): TapPoints | null;
    getCurrentMotion(): { id: string; vrma_path: string } | null;
  };
  config: TapConfig;
  /** The user's closeness to the character, read on each pat start and region tap. */
  getCloseness: () => Closeness;
  drainSignals?: () => SignalGroup[];
  /** The press in hand woke her from the deep doze, so she shows how she wakes and nothing for the press. */
  pressWokeFromDeep?: () => boolean;
  now?: () => number;
}

function isPoint(value: unknown): value is CssPoint {
  if (!value || typeof value !== "object") return false;
  const point = value as Partial<CssPoint>;
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function isTapPoints(value: unknown): value is TapPoints {
  if (!value || typeof value !== "object") return false;
  const points = value as Partial<TapPoints>;
  return (
    typeof points.charHpx === "number" &&
    Number.isFinite(points.charHpx) &&
    points.charHpx > 0 &&
    (points.head === null || isPoint(points.head)) &&
    (points.chest === null || isPoint(points.chest)) &&
    (points.hips === null || isPoint(points.hips))
  );
}

export function createTapSource(deps: TapSourceDeps): TapSource {
  const now = deps.now ?? Date.now;
  const clicks: number[] = [];
  let lastTouchCueTs = Number.NEGATIVE_INFINITY;
  let lastTouchMarkTs = Number.NEGATIVE_INFINITY;
  let patStartTs: number | null = null;

  function motionFor(id: string): string {
    const closeness = deps.getCloseness();
    if (closeness === "neutral") return id;
    return deps.config.closeness_motions?.[id]?.[closeness] ?? id;
  }

  function emotionForRegion(region: TapRegion): string | undefined {
    const closeness = deps.getCloseness();
    if (closeness !== "neutral") {
      const override = deps.config.closeness_emotions?.[region]?.[closeness];
      if (override !== undefined) return override;
    }
    return deps.config.region_emotions?.[region];
  }

  function markForRegion(region: TapRegion): ReactionMarkId | undefined {
    const closeness = deps.getCloseness();
    if (closeness !== "neutral") {
      const override = deps.config.closeness_marks?.[region]?.[closeness];
      if (override !== undefined) return override;
    }
    return deps.config.region_marks?.[region];
  }

  function takeTouchMark(
    ts: number,
    region: TapRegion | null,
    opts?: { force?: boolean; mark?: ReactionMarkId },
  ): ReactionMarkId | undefined {
    const force = opts?.force === true;
    if (!force && ts - lastTouchMarkTs < deps.config.touch_emotion_hold_ms) return undefined;
    const mark = opts?.mark ?? (region ? markForRegion(region) : undefined);
    if (mark === undefined) return undefined;
    lastTouchMarkTs = ts;
    return mark;
  }

  function pushTapSpam(ts: number, mark: ReactionMarkId): void {
    const spamMark = takeTouchMark(ts, null, { force: true, mark });
    if (spamMark === undefined) return;
    deps.bus.push({
      source: "os_event_watcher",
      event_name: "user.tap_spam",
      ts,
      payload: { mark: spamMark },
    });
  }

  function regionAt(pos: CssPoint): TapRegion | null {
    let points = deps.renderer.getTapPoints();
    if (points !== null && !isTapPoints(points)) {
      log.warn("invalid_tap_projection", points);
      points = null;
    }
    return points
      ? classifyTapRegion(pos, points, points.charHpx, deps.config.region_radius_frac)
      : null;
  }

  function pushPlainTap(ts: number): void {
    deps.bus.push({
      source: "os_event_watcher",
      event_name: "user.tap",
      ts,
    });
  }

  function endPat(withCue: boolean): void {
    try {
      const ts = now();
      const heldMs = patStartTs === null ? 0 : ts - patStartTs;
      patStartTs = null;
      deps.bus.push({
        source: "os_event_watcher",
        event_name: "user.pat_end",
        ts,
      });

      const cue = deps.config.region_cues?.head;
      if (!withCue || !cue || ts - lastTouchCueTs < deps.config.touch_cue_cooldown_ms) {
        return;
      }
      lastTouchCueTs = ts;
      // A pat is at least pat_hold_ms long — never report the hold as no time at all.
      const durationS = Math.max(1, Math.round(heldMs / 1000));
      deps.bus.push({
        source: "os_event_watcher",
        event_name: "proactive.head_pat",
        ts,
        payload: {
          cue_id: "head_pat",
          label: cue.label,
          ...(cue.context !== undefined ? { context: cue.context } : {}),
          duration_s: durationS,
        },
      });
    } catch (error) {
      log.warn("pat_end_failed", error);
    }
  }

  return {
    handleClick(pos) {
      try {
        const ts = now();
        while (clicks.length > 0 && ts - clicks[0] >= deps.config.spam_window_ms) {
          clicks.shift();
        }
        clicks.push(ts);

        // The head belongs to the pat gesture — a tap that lands there is a plain tap.
        const classified = regionAt(pos);
        log.debug("tap", { x: pos.x, y: pos.y, region: classified });
        const region = classified === "head" ? null : classified;

        const isSpam = clicks.length >= deps.config.spam_count;
        const spamMark = isSpam && !deps.pressWokeFromDeep?.() ? deps.config.spam_mark : undefined;
        if (isSpam) {
          clicks.length = 0;
          if (!region) {
            if (spamMark !== undefined) pushTapSpam(ts, spamMark);
            let signals: SignalGroup[] = [];
            try {
              signals = deps.drainSignals?.() ?? [];
            } catch (error) {
              log.warn("signal_drain_failed", error);
            }
            deps.bus.push({
              source: "os_event_watcher",
              event_name: "proactive.tap_bored",
              ts,
              payload: {
                cue_id: "tap_bored",
                label: deps.config.bored_cue.label,
                ...(deps.config.bored_cue.context !== undefined
                  ? { context: deps.config.bored_cue.context }
                  : {}),
                ...(signals.length > 0 ? { signals } : {}),
              },
            });
            return;
          }
        }

        if (!region) {
          pushPlainTap(ts);
          return;
        }

        // ponytail: one cooldown shared across all regions — go per-region if it bites.
        const cue = deps.config.region_cues?.[region];
        if (cue && ts - lastTouchCueTs >= deps.config.touch_cue_cooldown_ms) {
          lastTouchCueTs = ts;
          deps.bus.push({
            source: "os_event_watcher",
            event_name: `proactive.touch_${region}`,
            ts,
            payload: {
              cue_id: `touch_${region}`,
              label: cue.label,
              ...(cue.context !== undefined ? { context: cue.context } : {}),
            },
          });
        }

        if (deps.pressWokeFromDeep?.()) {
          pushPlainTap(ts);
          return;
        }

        const motionId = motionFor(deps.config.region_motions[region]);
        let currentMotion: { id: string; vrma_path: string } | null = null;
        try {
          currentMotion = deps.renderer.getCurrentMotion();
        } catch (error) {
          log.warn("current_motion_read_failed", error);
        }
        if (currentMotion?.id === motionId) {
          if (isSpam && spamMark !== undefined) pushTapSpam(ts, spamMark);
          return;
        }

        const emotionId = emotionForRegion(region);
        const mark =
          isSpam && spamMark !== undefined
            ? takeTouchMark(ts, region, { force: true, mark: spamMark })
            : takeTouchMark(ts, region);
        deps.bus.push({
          source: "os_event_watcher",
          event_name: "user.tap_region",
          ts,
          payload: {
            motion_id: motionId,
            ...(emotionId ? { emotion_id: emotionId } : {}),
            ...(mark !== undefined ? { mark } : {}),
          },
        });
      } catch (error) {
        log.warn("tap_handling_failed", error);
      }
    },

    isHeadPoint(pos) {
      try {
        return regionAt(pos) === "head";
      } catch (error) {
        log.warn("head_classification_failed", error);
        return false;
      }
    },

    handlePatStart() {
      try {
        const ts = now();
        patStartTs = ts;
        if (deps.pressWokeFromDeep?.()) {
          pushPlainTap(ts);
          return;
        }
        const emotionId = emotionForRegion("head");
        const mark = takeTouchMark(ts, "head");
        deps.bus.push({
          source: "os_event_watcher",
          event_name: "user.pat_start",
          ts,
          payload: {
            motion_id: motionFor(deps.config.region_motions.head),
            ...(emotionId ? { emotion_id: emotionId } : {}),
            ...(mark !== undefined ? { mark } : {}),
          },
        });
      } catch (error) {
        log.warn("pat_start_failed", error);
      }
    },

    handlePatEnd() {
      endPat(true);
    },

    handlePatAbort() {
      endPat(false);
    },
  };
}
