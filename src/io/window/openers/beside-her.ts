/** Follows her pet window: places a companion beside her, keeps a dragged one where the user put it, and owns drag detection and the pet-move subscription. */

import type { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { ScreenRect } from "../../../contract";
import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";
import { screenWindow } from "../geometry/tauri-frame-window";

const log = createLogger("beside-her");

export type Side = "left" | "right";

export interface BesideHer {
  /** Records where the companion was created, the spot a later move is measured from. */
  created(at: Pick<ScreenRect, "x" | "y">): void;
  /** Places the companion beside her unless the user dragged it; resolves the side it landed on, or null when it did not move. */
  place(): Promise<Side | null>;
  /** Keeps a dragged companion's place with the box `rect` computes for its frame; one not dragged goes back beside her. */
  resizeInPlace(rect: (frame: ScreenRect) => Promise<ScreenRect>): Promise<void>;
  /** True once the companion's window was seen away from where it was placed. */
  isDragged(): boolean;
  dispose(): void;
}

export function createBesideHer(deps: {
  companion(): Promise<WebviewWindow | null>;
  rect(): Promise<ScreenRect & { side: Side }>;
  /** Whether following her is allowed now: the window is up and she is not away or closing it. */
  canFollow(): boolean;
  queue(step: () => Promise<void>): void;
}): BesideHer {
  let placed: { x: number; y: number } | null = null;
  let dragged = false;
  let offPetMove: (() => void) | undefined;
  let petMovePending = false;
  let petMoveToken = 0;
  let disposed = false;

  function detachPetMove(): void {
    petMoveToken++;
    petMovePending = false;
    offPetMove?.();
    offPetMove = undefined;
  }

  /** Reads where the OS really put the companion; a frame away from the placed spot marks it dragged. */
  async function noticeDrag(win: WebviewWindow): Promise<ScreenRect> {
    const frame = await screenWindow(win).frame();
    if (placed !== null && (Math.abs(frame.x - placed.x) > 1 || Math.abs(frame.y - placed.y) > 1)) {
      dragged = true;
    }
    return frame;
  }

  /** Places the companion beside her, then records the origin the OS left it at. */
  async function placeBesideHer(win: WebviewWindow): Promise<Side | null> {
    const at = await deps.rect();
    if (disposed || !deps.canFollow()) return null;
    const sw = screenWindow(win);
    await sw.setFrame(at);
    const origin = await sw.frame();
    placed = { x: origin.x, y: origin.y };
    return at.side;
  }

  async function place(): Promise<Side | null> {
    if (disposed || dragged || !deps.canFollow()) return null;
    const win = await deps.companion();
    if (!win || disposed || !deps.canFollow()) return null;
    await noticeDrag(win);
    if (disposed || dragged || !deps.canFollow()) return null;
    return placeBesideHer(win);
  }

  async function resizeInPlace(rect: (frame: ScreenRect) => Promise<ScreenRect>): Promise<void> {
    // A window that was following when the resize started stays put if she left in the meantime.
    const following = !disposed && deps.canFollow();
    if (disposed) return;
    const win = await deps.companion();
    if (!win || disposed) return;
    const frame = await noticeDrag(win);
    if (disposed || (following && !deps.canFollow())) return;
    if (dragged) {
      const at = await rect(frame);
      if (disposed || (following && !deps.canFollow())) return;
      await screenWindow(win).setFrame(at);
      return;
    }
    if (!deps.canFollow()) return;
    await placeBesideHer(win);
  }

  function subscribePetMove(): void {
    if (offPetMove || petMovePending || !isTauri() || disposed) return;
    const token = ++petMoveToken;
    petMovePending = true;
    void screenWindow()
      .onMoved(() => {
        deps.queue(async () => {
          if (disposed || !deps.canFollow()) return;
          await place();
        });
      })
      .then((unlisten) => {
        if (token !== petMoveToken || disposed) {
          unlisten();
          return;
        }
        petMovePending = false;
        offPetMove = unlisten;
      })
      .catch((error) => {
        if (token === petMoveToken) petMovePending = false;
        log.warn("beside_her_pet_move_listen_failed", { error: String(error) });
      });
  }

  subscribePetMove();

  return {
    created(at) {
      placed = { x: at.x, y: at.y };
      dragged = false;
    },
    place,
    resizeInPlace,
    isDragged: () => dragged,
    dispose() {
      disposed = true;
      detachPetMove();
    },
  };
}
