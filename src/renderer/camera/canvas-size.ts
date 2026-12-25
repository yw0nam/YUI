/** Canvas size — sizes the renderer and rig to the mount, draws on change, tracks its rect. */

export interface CanvasSizeDeps {
  mount: HTMLElement;
  setSize: (w: number, h: number) => void;
  resizeRig: (w: number, h: number) => void;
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
  const { mount, setSize, resizeRig, draw } = deps;
  // Cached viewport-relative mount rect, refreshed with every resize.
  let mountRect = mount.getBoundingClientRect();

  function resize(): void {
    const w = mount.clientWidth || 1;
    const h = mount.clientHeight || 1;
    setSize(w, h);
    resizeRig(w, h);
    mountRect = mount.getBoundingClientRect();
    // setSize clears the canvas.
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
