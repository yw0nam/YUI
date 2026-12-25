import { isPaused, onPause } from "../scene/pause";

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    let remaining = ms;
    let started = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let off = () => {};
    const end = () => {
      off();
      resolve();
    };
    const arm = () => {
      started = Date.now();
      timer = setTimeout(end, remaining);
    };
    off = onPause((nowPaused) => {
      if (nowPaused) {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        remaining = Math.max(0, remaining - (Date.now() - started));
      } else if (timer === null) arm();
    });
    if (!isPaused()) arm();
  });
}

/** Calls `write` with the text as it grows, one letter at a time. */
export async function typeOut(text: string, perSecond: number, write: (part: string) => void) {
  for (let n = 1; n <= text.length; n++) {
    write(text.slice(0, n));
    await wait(1000 / perSecond);
  }
}
