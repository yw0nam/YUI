/** Waits for the pet window's page to take a new size and the renderer to refit to it. */

const nextFrame = (): Promise<void> =>
  new Promise((resolve) => window.requestAnimationFrame(() => resolve()));

/** Within a pixel: a fractional scale rounds the page's size either way. */
const near = (page: number, size: number): boolean => Math.abs(page - size) <= 1;

/** The longest wait (ms): 60 frames at 60 Hz. A hidden window draws none, so frames alone never end it. */
const REFIT_WAIT_MS = 1000;

async function refitFrames(width: number, height: number): Promise<void> {
  for (let frame = 0; frame < 60; frame += 1) {
    if (near(window.innerWidth, width) && near(window.innerHeight, height)) break;
    await nextFrame();
  }
  await nextFrame();
}

/** One frame past the page reaching `width` × `height`, so the renderer's refit has run, or `REFIT_WAIT_MS`, whichever comes first. */
export async function waitRefit(width: number, height: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, REFIT_WAIT_MS);
  });
  await Promise.race([refitFrames(width, height), deadline]);
  clearTimeout(timer);
}
