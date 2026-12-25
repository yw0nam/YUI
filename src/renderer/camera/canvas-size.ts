/**
 * Canvas size — applies the mount's CSS size to the renderer and camera rig,
 * redraws the scene at once, and tracks the mount rect for client→stage mapping.
 */

export interface CanvasSizeDeps {
  mount: HTMLElement;
  setSize: (w: number, h: number) => void;
  rigResize: (w: number, h: number) => void;
  draw: () => void;
}

export interface CanvasSize {
  /** Re-read the mount and apply its size now. */
  resize(): void;
  /** The mount's viewport-relative rect at the last applied size. */
  rect(): DOMRect;
  dispose(): void;
}

export function createCanvasSize(deps: CanvasSizeDeps): CanvasSize {
  const { mount, setSize, rigResize, draw } = deps;
  // Cached mount rect (viewport-relative); mount is inset:0, so its rect only
  // moves with the same layout changes that resize it.
  let mountRect = mount.getBoundingClientRect();

  function resize(): void {
    const w = mount.clientWidth || 1;
    const h = mount.clientHeight || 1;
    setSize(w, h);
    rigResize(w, h);
    mountRect = mount.getBoundingClientRect();
    draw();
  }
  resize();

  const observer = new ResizeObserver(resize);
  observer.observe(mount);

  return {
    resize,
    rect: () => mountRect,
    dispose() {
      observer.disconnect();
    },
  };
}
