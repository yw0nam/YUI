/** Follows her pet window: places a companion beside her, keeps a dragged one where the user put it, and owns drag detection and the pet-move subscription. */

import type { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { ScreenRect } from "../../../contract";
import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";
import { screenWindow } from "../geometry/tauri-frame-window";

const log = createLogger("beside-her");

type Side = "left" | "right";

export interface BesideHer {
  /** Records where the companion was created, the spot a later move is measured from. */
  created(at: Pick<ScreenRect, "x" | "y">): void;
  /** Places the companion beside her unless the user dragged it; the rect callback records the side. */
  place(): Promise<void>;
  /** Keeps a dragged companion's place with the box `rect` computes for its frame; one not dragged goes back beside her. */
  resizeInPlace(rect: (frame: ScreenRect) => Promise<ScreenRect>): Promise<void>;
  /** Follows her window's moves, trying again if the subscription failed before. */
  listen(): void;
  dispose(): void;
}

export function createBesideHer(deps: {
  companion(): Promise<WebviewWindow | null>;
  rect(): Promise<ScreenRect & { side: Side }>;
  /** Whether following her is allowed now: the window is up and she is not away or closing it. */
  canFollow(): boolean;
  /** Whether the window is still open, even while she is away. */
  isLive(): boolean;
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
  async function placeBesideHer(win: WebviewWindow): Promise<void> {
    const at = await deps.rect();
    if (disposed || !deps.isLive()) return;
    const sw = screenWindow(win);
    await sw.setFrame(at);
    const origin = await sw.frame();
    placed = { x: origin.x, y: origin.y };
  }

  async function place(): Promise<void> {
    if (disposed || dragged || !deps.canFollow()) return;
    const win = await deps.companion();
    if (!win || disposed) return;
    await noticeDrag(win);
    if (disposed || dragged) return;
    await placeBesideHer(win);
  }

  async function resizeInPlace(rect: (frame: ScreenRect) => Promise<ScreenRect>): Promise<void> {
    if (disposed || !deps.isLive()) return;
    const win = await deps.companion();
    if (!win || disposed || !deps.isLive()) return;
    const frame = await noticeDrag(win);
    if (disposed || !deps.isLive()) return;
    if (dragged) {
      const at = await rect(frame);
      if (disposed || !deps.isLive()) return;
      await screenWindow(win).setFrame(at);
      return;
    }
    if (!deps.canFollow()) return;
    await placeBesideHer(win);
  }

  function listen(): void {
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
        if (token !== petMoveToken || disposed || !deps.isLive()) {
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

  return {
    created(at) {
      placed = { x: at.x, y: at.y };
      dragged = false;
    },
    place,
    resizeInPlace,
    listen,
    dispose() {
      disposed = true;
      detachPetMove();
    },
  };
}
