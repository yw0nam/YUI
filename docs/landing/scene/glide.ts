import { isPaused } from "../shared/pause";

/** Draws a movement from 0 to 1 over `ms`; it stands still while the page is paused. */
export function glide(ms: number, draw: (share: number) => void): Promise<void> {
  return new Promise((done) => {
    let elapsed = 0;
    let last = performance.now();
    const step = (now: number) => {
      if (!isPaused()) elapsed += now - last;
      last = now;
      const share = Math.min(1, elapsed / ms);
      draw(share);
      if (share < 1) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
}
