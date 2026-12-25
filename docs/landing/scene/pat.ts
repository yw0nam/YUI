import type { Renderer } from "../../../src/renderer";
import { moveTo } from "../shared/dom";
import type { Reaction } from "./acting";

const PAT_HOLD_MS = 300;

export interface PatDeps {
  handle: HTMLElement;
  renderer: Pick<Renderer, "getTapPoints" | "onTick">;
  acting: { react(reaction: Reaction | null): void };
  /** Whether a press on her counts as a pat now. */
  enabled(): boolean;
  speak(): void;
}

/** A press held on her while she sits, or Enter on her handle, is a pat. */
export function createPat({ handle, renderer, acting, enabled, speak }: PatDeps): void {
  function coverHer(): void {
    handle.hidden = !enabled();
    if (handle.hidden) return;
    const points = renderer.getTapPoints();
    if (!points?.head || !points.hips) return;
    const { head, hips, charHpx } = points;
    const top = head.y - 0.16 * charHpx;
    const width = 0.42 * charHpx;
    moveTo(handle, hips.x - width / 2, top);
    handle.style.width = `${width}px`;
    handle.style.height = `${hips.y + 0.5 * charHpx - top}px`;
  }
  renderer.onTick(coverHer);

  let pressed: number | null = null;
  let patting = false;
  const begin = () => {
    if (patting || !enabled()) return;
    patting = true;
    acting.react("patted");
    speak();
  };
  const end = () => {
    if (pressed !== null) {
      clearTimeout(pressed);
      pressed = null;
    }
    if (!patting) return;
    patting = false;
    acting.react(null);
  };

  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || pressed !== null) return;
    handle.setPointerCapture(e.pointerId);
    pressed = window.setTimeout(() => {
      pressed = null;
      begin();
    }, PAT_HOLD_MS);
  });
  handle.addEventListener("lostpointercapture", end);
  handle.addEventListener("pointercancel", end);
  handle.addEventListener("click", (e) => {
    if (e.detail !== 0 || !enabled()) return;
    begin();
    window.setTimeout(end, PAT_HOLD_MS);
  });
}
