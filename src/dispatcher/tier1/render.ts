/** Tier-1 rendering: local directives, posture ledger, pin targets and the tap and pat faces, with no backend involved. */
import type { PeekConfig } from "../../config/validators/avatar/types";
import type { BodyState, ControlEnvelope, Posture, Reacted } from "../../contract";
import { PERCH_MOTION_ID } from "../../io/window/geometry/perch";
import type { Logger } from "../../logger";
import type { FaceLease, Renderer } from "../../renderer";
import type { BusEnvelope } from "../core/event-bus";
import {
  isSeatEntry,
  isSitDrop,
  type PeekDropPayload,
  parsePeekDropPayload,
  samePosture,
  tier1Directive,
} from "./directive";

export interface Tier1RenderDeps {
  renderer: Pick<
    Renderer,
    | "applyDirective"
    | "setPerchTarget"
    | "setPeekTarget"
    | "playMotion"
    | "getCurrentMotion"
    | "cutArmchair"
  >;
  peekConfig: () => PeekConfig;
  peek?: { enter(): Promise<void>; exit(): Promise<void> };
  log: Logger;
}

export interface Tier1Render {
  render(env: BusEnvelope): Reacted;
  getBodyState(): BodyState;
  /** The avatar moved on its own; posture returns to standing with a fresh stamp. */
  noteAvatarMoved(): void;
  /** Each posture change, wherever it is set; returns an unsubscribe fn. */
  onPosture(listener: (posture: Posture) => void): () => void;
  /** Gives a held pat face back. */
  dispose(): void;
}

export function createTier1Render(deps: Tier1RenderDeps): Tier1Render {
  const { renderer, log } = deps;

  // The face the pat currently holds, given back on release and on teardown.
  let patFace: FaceLease | null = null;
  // What the pat's start realized, handed back with its release so the head pat cue can report it.
  let patReacted: Reacted | null = null;
  // Wall clock, not the frame clock — since keeps running while the window is hidden.
  let bodyState: BodyState = { posture: { state: "standing" }, since: Date.now() };
  const postureListeners = new Set<(posture: Posture) => void>();

  function setPosture(posture: Posture): void {
    bodyState = { posture, since: Date.now() };
    for (const listener of postureListeners) listener(posture);
  }

  /** What the directive realized: the face it showed and the motion it actually started. */
  function realizedOf(directive: ControlEnvelope, face: FaceLease | null): Reacted {
    const realized: Reacted = {};
    if (face !== null && directive.emotion) realized.face = directive.emotion.id;
    const motionId = directive.motion?.id;
    if (motionId !== undefined) {
      try {
        if (renderer.getCurrentMotion()?.id === motionId) realized.motion = motionId;
      } catch (err) {
        log.warn("tier1.current_motion_read_failed", { error: String(err) });
      }
    }
    return realized;
  }

  /** tier1 event → renderer.applyDirective (local, backend-independent). */
  function renderTier1(env: BusEnvelope): Reacted {
    const peekDrop = env.event_name === "user.peek_drop" ? parsePeekDropPayload(env) : null;
    const sitDropEdge =
      isSitDrop(env.event_name) &&
      typeof env.payload?.edge_local_ypx === "number" &&
      Number.isFinite(env.payload.edge_local_ypx)
        ? env.payload.edge_local_ypx
        : null;
    if (env.event_name === "user.peek_drop" && !peekDrop) {
      log.warn("peek_drop.malformed", { seq_id: env.seq_id, payload: env.payload });
      return {};
    }
    if (isSitDrop(env.event_name) && sitDropEdge === null) {
      log.warn("perch_target.malformed", { seq_id: env.seq_id, payload: env.payload });
      return {};
    }
    updatePosture(env);
    const directive = tier1Directive(env, log);
    if (!directive) return {};
    log.info("fire", { seq_id: env.seq_id, event_name: env.event_name, tier: 1 });
    applyPinTargets(env, peekDrop, sitDropEdge);
    applyPeekState(env);
    try {
      // The sitter started window_sit; a repeat request would crossfade into another variant.
      if (isSeatEntry(env.event_name) && renderer.getCurrentMotion()?.id === PERCH_MOTION_ID)
        return {};
      if (peekDrop) {
        renderer.playMotion({
          id: "peek",
          mirror: peekDrop.side === deps.peekConfig().mirror_side,
        });
        return {};
      }
      const face = renderer.applyDirective(directive);
      const realized = realizedOf(directive, face);
      // The pat holds its face for the whole press; its release gives it back after the face hold.
      if (env.event_name === "user.pat_start") {
        patFace?.release();
        patFace = face;
        patReacted = realized;
        return realized;
      }
      if (env.event_name === "user.pat_end") {
        patFace?.releaseAfterHold();
        patFace = null;
        const pat = patReacted ?? {};
        patReacted = null;
        return pat;
      }
      if (env.event_name === "user.tap_region") {
        face?.releaseAfterHold();
      }
      return realized;
    } catch (err) {
      log.error("tier1.render_error", { error: String(err) });
      return {};
    }
  }

  function updatePosture(env: BusEnvelope): void {
    const app = env.payload?.app;
    const windowTitle = env.payload?.window_title;
    const perched = {
      ...(typeof app === "string" ? { app } : {}),
      ...(typeof windowTitle === "string" ? { window_title: windowTitle } : {}),
    };
    const peekSide = env.payload?.side;
    const peekEdge = peekSide === "left" || peekSide === "right" ? peekSide : undefined;
    let next: Posture;
    switch (env.event_name) {
      case "user.window_sit_drop":
      case "avatar.window_sit":
        next = { state: "sitting", perched_on: { ...perched, edge: "top" } };
        break;
      case "user.window_sit_enter":
        next = { state: "sitting" };
        break;
      case "avatar.armchair_sit":
        // A drag or a window that took her first keeps its posture.
        if (bodyState.posture.state !== "standing") return;
        next = { state: "sitting", seat: "armchair" };
        break;
      case "avatar.armchair_leave":
        // A drag or a window sit that took her keeps its posture.
        if (bodyState.posture.seat !== "armchair") return;
        next = { state: "standing" };
        break;
      case "user.peek_drop":
        next = {
          state: "peeking",
          perched_on: { ...perched, ...(peekEdge ? { edge: peekEdge } : {}) },
        };
        break;
      case "user.drag_start":
        next = { state: "dragging" };
        break;
      case "avatar.walk_start":
        next = { state: "walking" };
        break;
      case "avatar.climb_start":
        next = { state: "climbing" };
        break;
      case "avatar.fall_start":
        next = { state: "falling" };
        break;
      case "avatar.fall_end":
        if (bodyState.posture.state !== "falling") return;
        next = { state: "standing" };
        break;
      case "user.drag_end":
        // A drop's release can land after the fall began; the fall owns the posture until it ends.
        if (bodyState.posture.state === "falling") return;
        next = { state: "standing" };
        break;
      case "user.window_sit_exit":
      case "user.peek_exit":
      case "avatar.walk_end":
      case "avatar.climb_end":
        next = { state: "standing" };
        break;
      default:
        return;
    }
    // Re-affirming the posture already held is not a change — `since` keeps its original stamp.
    if (samePosture(bodyState.posture, next)) return;
    setPosture(next);
  }

  function applyPeekState(env: BusEnvelope): void {
    if (!deps.peek) return;
    try {
      const operation =
        env.event_name === "user.peek_drop"
          ? deps.peek.enter()
          : env.event_name === "user.peek_exit" ||
              env.event_name === "user.drag_start" ||
              isSeatEntry(env.event_name)
            ? deps.peek.exit()
            : null;
      void operation?.catch((err) => log.error("tier1.peek_state_error", { error: String(err) }));
    } catch (err) {
      log.error("tier1.peek_state_error", { error: String(err) });
    }
  }

  function applyPinTargets(
    env: BusEnvelope,
    peekDrop: PeekDropPayload | null,
    sitDropEdge: number | null,
  ): void {
    try {
      // Before the drag clip is asked for: the armchair's pose hold drops it.
      if (env.event_name === "user.drag_start") renderer.cutArmchair();

      if (peekDrop) {
        renderer.setPerchTarget(null);
        renderer.setPeekTarget({ targetXpx: peekDrop.targetLocalXpx });
        return;
      }

      if (
        env.event_name === "user.peek_exit" ||
        env.event_name === "user.drag_start" ||
        env.event_name.startsWith("user.window_sit_") ||
        env.event_name === "avatar.window_sit"
      ) {
        renderer.setPeekTarget(null);
      }

      if (env.event_name === "user.window_sit_exit" || env.event_name === "user.drag_start") {
        renderer.setPerchTarget(null);
        return;
      }
      if (isSitDrop(env.event_name) && sitDropEdge !== null) {
        renderer.setPerchTarget({ edgeLocalYpx: sitDropEdge });
      }
    } catch (err) {
      log.error("tier1.pin_target_error", { error: String(err) });
    }
  }

  return {
    render: renderTier1,
    getBodyState() {
      return bodyState;
    },
    noteAvatarMoved() {
      setPosture({ state: "standing" });
    },
    onPosture(listener) {
      postureListeners.add(listener);
      return () => {
        postureListeners.delete(listener);
      };
    },
    dispose() {
      patFace?.release();
      patFace = null;
      patReacted = null;
    },
  };
}
