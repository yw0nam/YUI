/**
 * placement — programmatic perch placement for agent-driven gestures.
 *
 * The inverse of the drag flow: the target is named instead of inferred, so this moves
 * the pet window until the seat lands on it, then hands the commit to the same sit /
 * peek commit a real drop uses. Never throws to the caller beyond what `invoke` does.
 */

import type { PeekConfig } from "../../../../config/validators/avatar/types";
import type { ScreenPoint, WindowRect } from "../../../../contract";
import type { ReadFootprint } from "../../../../io/window/geometry/footprint";
import type {
  PlacementOptions,
  PlacementRequest,
  PlacementResult,
} from "../../../../io/window/geometry/perch";
import { containsSeat } from "../../../../io/window/geometry/perch";
import { createLogger } from "../../../../logger";
import type { DropInvoke, DropWindow } from "./perch-watch";

const log = createLogger("window-drop");

/** What a commit landed on; placement only reads the kind. */
interface CommitOutcome {
  kind: "sit" | "peek" | "none" | "interrupted";
}

export interface PlacementDeps {
  /** Where she is on screen, in screen points. */
  footprint: ReadFootprint;
  invoke: DropInvoke;
  getWindow: () => DropWindow;
  getPeekConfig: () => PeekConfig;
  /** Stop the follow of an armed sit before the placement moves the pet window itself. */
  stopFollow(): void;
  commitSit(
    dropped: WindowRect,
    pos: { x: number; y: number },
    charHpx: number,
    suppressCue: boolean,
    origin: "commit" | "adopt",
  ): Promise<CommitOutcome>;
  commitPeek(
    target: WindowRect,
    side: "left" | "right",
    pos: { x: number; y: number },
    charHpx: number,
    peekConfig: PeekConfig,
    suppressCue: boolean,
  ): CommitOutcome;
}

/**
 * Every window the app owns, front-to-back: exact owner-name matches first, then
 * partial ones. Plural because the frontmost match is not always sittable — Stage
 * Manager keeps thumbnails of the same app in front of the real window.
 */
function matchesByApp(windows: WindowRect[], app: string): number[] {
  const needle = app.toLowerCase();
  const indices = windows.map((_, i) => i);
  const exact = indices.filter((i) => windows[i].ownerName?.toLowerCase() === needle);
  const partial = indices.filter(
    (i) => !exact.includes(i) && windows[i].ownerName?.toLowerCase().includes(needle),
  );
  return [...exact, ...partial];
}

/** Where the seat must land (global points) for the requested gesture. */
function seatPointFor(request: PlacementRequest, target: WindowRect): ScreenPoint {
  if (request.kind === "sit") {
    return { x: target.x + target.width / 2, y: target.y };
  }
  return {
    x: request.side === "left" ? target.x : target.x + target.width,
    y: target.y + target.height / 2,
  };
}

export function createPlacement(
  deps: PlacementDeps,
): (request: PlacementRequest, opts?: PlacementOptions) => Promise<PlacementResult> {
  const {
    footprint: readFootprint,
    invoke,
    getWindow,
    getPeekConfig,
    stopFollow,
    commitSit,
    commitPeek,
  } = deps;

  return async function placeOn(
    request: PlacementRequest,
    opts?: PlacementOptions,
  ): Promise<PlacementResult> {
    const win = getWindow();
    const move = win.moveTo?.bind(win);
    if (!move) return { ok: false, reason: "unsupported" };

    // The seat and the frame it is measured against are read together, so neither skews.
    const [footprint, frame] = await Promise.all([readFootprint(), win.frame()]);
    if (!footprint) return { ok: false, reason: "unsupported" };
    const windows = await invoke("list_windows");
    // Front-to-back: sit considers the named window, or every window the app owns;
    // peek the frontmost window outright.
    const candidates =
      request.kind === "peek"
        ? [0]
        : "windowNumber" in request
          ? windows.flatMap((w, i) => (w.windowNumber === request.windowNumber ? [i] : []))
          : matchesByApp(windows, request.app);
    if (candidates.length === 0 || windows.length === 0) {
      return { ok: false, reason: "not_found" };
    }
    // Where her seat sits relative to her window origin, read with the frame.
    const seatOffset = { x: footprint.seat.x - frame.x, y: footprint.seat.y - frame.y };
    // Take the frontmost candidate whose own seat point is reachable. The covered
    // predicate is the drop path's: a window in front of that candidate holding its
    // seat point means the character would land on that window's surface instead.
    // Only when no candidate is reachable is the request genuinely blocked.
    let chosen: { index: number; target: WindowRect; next: ScreenPoint } | undefined;
    for (const index of candidates) {
      const target = windows[index];
      // A named window seat keeps the place her window had there; an app request
      // lands the seat on the window's top-edge center.
      const next =
        request.kind === "sit" && "windowNumber" in request
          ? request.at
          : (() => {
              const seat = seatPointFor(request, target);
              return {
                x: frame.x + (seat.x - footprint.seat.x),
                y: frame.y + (seat.y - footprint.seat.y),
              };
            })();
      const seat =
        request.kind === "sit" && "windowNumber" in request
          ? { x: next.x + seatOffset.x, y: next.y + seatOffset.y }
          : seatPointFor(request, target);
      if (!windows.some((w, i) => i < index && containsSeat(w, seat))) {
        chosen = { index, target, next };
        break;
      }
      log.debug("placement.candidate_covered", {
        kind: request.kind,
        targetWindowNumber: target.windowNumber,
        seatX: Math.round(seat.x),
        seatY: Math.round(seat.y),
      });
    }
    if (!chosen) {
      log.debug("placement.blocked", { kind: request.kind, candidates: candidates.length });
      return { ok: false, reason: "blocked" };
    }
    const { target, next } = chosen;
    const origin = request.kind === "sit" && "windowNumber" in request ? request.origin : "commit";

    stopFollow();
    await move(next.x, next.y);
    // The move may be clamped or cross onto another monitor, so the frame is read again after it.
    const applied = await win.frame();
    const at = { x: applied.x, y: applied.y };
    log.debug("placement.moved", {
      kind: request.kind,
      x: at.x,
      y: at.y,
      requestedXPts: next.x,
      requestedYPts: next.y,
    });
    // Last gate before any side effect: a drag that started during the move wins, and
    // abandoning here keeps the reported outcome honest — nothing was pushed or armed.
    if (opts?.shouldAbort?.()) {
      log.debug("placement.aborted", { kind: request.kind });
      return { ok: false, reason: "interrupted" };
    }
    if (request.kind === "sit") {
      const outcome = await commitSit(target, at, footprint.box.height, true, origin);
      if (outcome.kind === "interrupted") return { ok: false, reason: "interrupted" };
      if (outcome.kind === "none") return { ok: false, reason: "not_found" };
    } else {
      commitPeek(target, request.side, at, footprint.box.height, getPeekConfig(), true);
    }
    return { ok: true, kind: request.kind };
  };
}
