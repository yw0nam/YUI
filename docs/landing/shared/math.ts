export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Calls `write` with the text as it grows, one letter at a time. */
export async function typeOut(text: string, perSecond: number, write: (part: string) => void) {
  for (let n = 1; n <= text.length; n++) {
    write(text.slice(0, n));
    await wait(1000 / perSecond);
  }
}
