import { $ } from "../shared/dom";

const stage = $("stage");

/** The page as her monitor, in CSS px; its bottom edge is the floor. */
export const page = () => ({ x: 0, y: 0, width: stage.clientWidth, height: stage.clientHeight });

/** A phone held upright; on its side it has no height to spare over the browser. */
export const narrow = () => stage.clientWidth <= 760 && stage.clientHeight >= 500;

/** Her window's size: the app's 400 x 600, smaller where the page has less room. */
export function herSize() {
  const k = Math.min(1, stage.clientWidth / (narrow() ? 560 : 1200), stage.clientHeight / 820);
  return { width: Math.round(400 * k), height: Math.round(600 * k) };
}
