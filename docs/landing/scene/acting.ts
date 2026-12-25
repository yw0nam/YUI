import type { FaceLease, MotionClaim, Renderer } from "../../../src/renderer";
import type { ToolPanelsPresentation } from "../../../src/renderer/tool-panels/presentation";
import { STANCES } from "../her/assets";
import { wait } from "../shared/clock";
import { reduced } from "../shared/dom";
import { standsLeft } from "./layout";

export type Cue =
  | "arrived"
  | "settled"
  | "searching"
  | "surprised"
  | "puzzled"
  | "solved"
  | "telling"
  | "pointing"
  | "offering"
  | "tapping"
  | "watching";
export type Reaction = "patted" | "riding";

export type Face = readonly [
  id: "happy" | "relaxed" | "surprised" | "angry" | "curious",
  intensity: number,
];
type Panels = Pick<ToolPanelsPresentation, "puzzle" | "lookAtListener">;

interface Act {
  face?: Face;
  /** The face she settles into after a moment. */
  calmed?: Face;
  /** The last act goes on this long first: a gesture outlasts a short line. */
  afterMs?: number;
  stance?: keyof typeof STANCES;
  clip?: "settle" | "guide";
  /** How long she holds the clip's end before she stands as `stance` again. */
  holdMs?: number;
  /** Her seat's pose. */
  seat?: "sit_tell" | "sit_lounge";
  panels?: Panels;
  /** Her panel waits until she sits: she climbs with both hands. */
  onceSeated?: boolean;
  /** She looks down at the page. */
  reads?: boolean;
}

const working: Panels = { puzzle: "none", lookAtListener: false };
/** Small by her card: no wide smile, no folded hands. */
const ACTS: Record<Cue, Act> = {
  arrived: { stance: "lean", face: ["curious", 0.5], calmed: ["relaxed", 0.35] },
  settled: { stance: "lean", clip: "settle", holdMs: 3400, face: ["happy", 0.25] },
  searching: { panels: working, onceSeated: true },
  surprised: { reads: true, face: ["surprised", 0.25] },
  puzzled: { panels: { puzzle: "puzzled", lookAtListener: false } },
  solved: { panels: { puzzle: "solved", lookAtListener: true }, face: ["happy", 0.4] },
  telling: { seat: "sit_tell", face: ["happy", 0.35] },
  pointing: { stance: "own", clip: "guide", face: ["happy", 0.35] },
  offering: { stance: "own", face: ["happy", 0.25], afterMs: 1900 },
  tapping: { stance: "own", panels: working, face: ["happy", 0.35] },
  watching: { seat: "sit_lounge", face: ["relaxed", 0.45] },
};
/** What the visitor's hand causes lies over the cue. */
const REACTIONS: Record<Reaction, { face: Face; mark?: "note" }> = {
  patted: { face: ["relaxed", 0.6], mark: "note" },
  riding: { face: ["angry", 0.3] },
};

const CALMS_MS = 1600;

type FacePort = Pick<Renderer, "showFace">;
/** Holds one face at a time and gives the last one back. */
export function createFace(renderer: FacePort): (face: Face | null) => void {
  let lease: FaceLease | null = null;
  return (face) => {
    const last = lease;
    lease = face && renderer.showFace({ id: face[0], intensity: face[1], variant: "base" });
    last?.release();
  };
}

/** Plays one cue at a time: the next one, or null, gives the last one's face, clip and panels back. */
export function createActing(
  renderer: Pick<
    Renderer,
    | "showFace"
    | "playMotion"
    | "releaseKeptMotion"
    | "setIdleVariants"
    | "setToolPanels"
    | "setGazeAversion"
    | "showReactionMark"
    | "isPerched"
    | "preloadMotion"
    | "onTick"
  >,
): { act(cue: Cue | null): void; react(reaction: Reaction | null): void } {
  const base = createFace(renderer);
  const over = createFace(renderer);
  let claim: MotionClaim | null = null;
  let panels = false;
  let playing: Act | null = null;
  let stopWaiting = () => {};

  const show = (next: Panels) => {
    panels = true;
    renderer.setToolPanels({
      kinds: ["web"],
      held: "web",
      reducedMotion: reduced,
      hand: "right",
      ...next,
    });
  };
  const letGo = (held: MotionClaim) => {
    renderer.releaseKeptMotion();
    held.release();
  };
  const showOnceSeated = (next: Panels) => {
    stopWaiting = renderer.onTick(() => {
      if (!renderer.isPerched()) return;
      stopWaiting();
      show(next);
    });
  };
  function play(act: Act) {
    stopWaiting();
    playing = act;
    base(act.face ?? null);
    const { calmed } = act;
    if (calmed) {
      void wait(CALMS_MS).then(() => {
        if (playing === act) base(calmed);
      });
    }
    renderer.setGazeAversion(act.reads ? { yawDeg: -22, pitchDeg: -24 } : null);
    if (act.stance) {
      renderer.setIdleVariants([STANCES[act.stance]]);
    }
    const last = claim;
    claim = null;
    if (act.clip && !reduced) {
      claim = renderer.playMotion({ id: act.clip, keep: true, mirror: standsLeft() });
    } else if (act.seat && renderer.isPerched()) renderer.playMotion({ id: act.seat });
    if (last?.isActive()) letGo(last);
    if (claim && act.holdMs) {
      const held = claim;
      void wait(act.holdMs).then(() => {
        if (claim === held && held.isActive()) letGo(held);
      });
    }
    if (!act.panels) {
      if (panels) renderer.setToolPanels(null);
      panels = false;
    } else if (act.onceSeated) showOnceSeated(act.panels);
    else show(act.panels);
  }

  return {
    act(cue) {
      if (cue === "arrived") {
        for (const id of ["settle", "guide", "sit_tell", "sit_lounge"])
          void renderer.preloadMotion(id);
      }
      const next: Act = cue ? ACTS[cue] : {};
      const last = playing;
      if (!next.afterMs) play(next);
      else {
        void wait(next.afterMs).then(() => {
          if (playing === last) play(next);
        });
      }
    },
    react(reaction) {
      const now = reaction && REACTIONS[reaction];
      over(now?.face ?? null);
      if (now?.mark) renderer.showReactionMark(now.mark);
    },
  };
}
