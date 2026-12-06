/** Where a staging places itself: the top of her head and her chest, each with its own fallback. */
import type { Point } from "./staging-primitives";

/** What the renderer reads of her, in the window's CSS px; any part may be missing. */
export interface StagingReads {
  tap: { head: Point | null; chest: Point | null } | null;
  silhouette: { left: number; right: number; top: number } | null;
}

/** Without a read, the head top sits at 9% of the window's height and the chest at 30%. */
const HEAD_TOP = 0.09;
const CHEST = 0.3;

export function stagingAnchors(
  reads: StagingReads,
  size: { width: number; height: number },
): { head: Point; chest: Point } {
  const { tap, silhouette } = reads;
  const head = {
    x: tap?.head?.x ?? (silhouette ? (silhouette.left + silhouette.right) / 2 : size.width / 2),
    y: silhouette?.top ?? tap?.head?.y ?? size.height * HEAD_TOP,
  };
  return { head, chest: tap?.chest ?? { x: head.x, y: size.height * CHEST } };
}
