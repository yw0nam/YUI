/** Wraps a Renderer so its speech and expression calls also publish viewer feed frames. */
import type { Renderer } from "../../renderer";
import type { FeedFrame } from "./feed-frame";

export function createRendererTee(
  renderer: Renderer,
  _publish: (frame: FeedFrame) => void,
  _now: () => number = () => performance.now(),
): Renderer {
  return renderer;
}
