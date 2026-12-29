/** Plays a push's clips one after the other without the idle pose between them, calling back at a contact time. */

import type { MotionChangeEvent, MotionClaim, Renderer } from "../../../../renderer";

export interface ChainClip {
  id: string;
  mirror: boolean;
  /** Playhead time (s) when `onContact` fires, once for this clip. */
  contactS?: number;
  /** Playhead time (s) when `onMark` fires, once for this clip. */
  markS?: number;
}

interface ClipChainResult {
  /** The last clip whose claim started, or null when none did. */
  played: string | null;
  /** Whether every clip reached its end, or a motion took the body, or the signal aborted. */
  end: "finished" | "lost";
}

interface ClipChainArgs {
  renderer: Pick<Renderer, "onTick" | "playMotion" | "onMotionChange" | "getCurrentMotionTime">;
  clips: readonly ChainClip[];
  signal: AbortSignal;
  /** Called once per clip whose playhead crosses its contact time. */
  onContact(clip: ChainClip): void;
  /** Called once per clip whose playhead crosses its mark time. */
  onMark?: (clip: ChainClip) => void;
}

export function playClips(args: ClipChainArgs): Promise<ClipChainResult> {
  const { renderer, clips, signal, onContact, onMark } = args;
  return new Promise<ClipChainResult>((resolve) => {
    let index = 0;
    let played: string | null = null;
    let claim: MotionClaim | null = null;
    /** The motion id this chain expects to hold the body; a different started motion took it. */
    let expecting: string | null = null;
    let contacted = false;
    let marked = false;
    let prevTime = 0;
    let done = false;
    let offTick: () => void = () => {};
    let offMotion: () => void = () => {};

    const finish = (end: "finished" | "lost", release: boolean): void => {
      if (done) return;
      done = true;
      offTick();
      offMotion();
      signal.removeEventListener("abort", onAbort);
      expecting = null;
      if (release) claim?.release();
      claim = null;
      resolve({ played, end });
    };

    const onAbort = (): void => finish("lost", true);

    const onMotion = (event: MotionChangeEvent): void => {
      if (done) return;
      if (event.type === "started") {
        if (expecting !== null && event.motion.id !== expecting) finish("lost", false);
        return;
      }
      if (event.id !== expecting) return;
      // Our clip ending hands over to the next; a replaced one lost the body.
      if (event.reason !== "finished") {
        finish("lost", false);
        return;
      }
      if (index + 1 < clips.length) startClip(index + 1);
      else finish("finished", false);
    };

    const startClip = (i: number): boolean => {
      index = i;
      contacted = false;
      marked = false;
      prevTime = 0;
      expecting = clips[i].id;
      const next = renderer.playMotion({ id: clips[i].id, mirror: clips[i].mirror });
      if (next === null) {
        finish("lost", false);
        return false;
      }
      claim = next;
      played = clips[i].id;
      return true;
    };

    const tick = (): void => {
      if (done) return;
      if (signal.aborted) {
        finish("lost", true);
        return;
      }
      if (!claim?.isActive()) return;
      const t = renderer.getCurrentMotionTime();
      if (t === null) return;
      const clip = clips[index];
      if (
        clip.contactS !== undefined &&
        !contacted &&
        prevTime < clip.contactS &&
        t >= clip.contactS
      ) {
        contacted = true;
        onContact(clip);
      }
      if (clip.markS !== undefined && !marked && prevTime < clip.markS && t >= clip.markS) {
        marked = true;
        onMark?.(clip);
      }
      prevTime = t;
    };

    offTick = renderer.onTick(tick);
    offMotion = renderer.onMotionChange(onMotion);
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) {
      finish("lost", false);
      return;
    }
    startClip(0);
  });
}
