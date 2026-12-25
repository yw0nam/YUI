const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Settles when her canvas has taken the size of her box. */
export async function refitted(): Promise<void> {
  await nextFrame();
  await nextFrame();
}
