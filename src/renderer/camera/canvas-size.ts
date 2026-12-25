/** Canvas size — sizes the renderer and rig to the mount, draws on change, tracks its rect. */

export interface CanvasSizeDeps {
  mount: HTMLElement;
  setSize: (w: number, h: number) => void;
  resizeRig: (w: number, h: number) => void;
  draw: () => void;
}

export interface CanvasSize {
  /** Applies the mount's size to the camera, and sets and draws the canvas when the size is new. */
  resize(): void;
  /** The mount's viewport-relative rect at the last applied size. */
  rect(): DOMRect;
  dispose(): void;
}

export function createCanvasSize(deps: CanvasSizeDeps): CanvasSize {
  const { mount, setSize, resizeRig, draw } = deps;
  // Cached viewport-relative mount rect, refreshed with every resize.
  let mountRect: DOMRect;
  let canvasWidth = 0;
  let canvasHeight = 0;

  function readMountSize(): [number, number] {
    return [mount.clientWidth || 1, mount.clientHeight || 1];
  }

  function applySize(w: number, h: number): void {
    setSize(w, h);
    canvasWidth = w;
    canvasHeight = h;
    resizeRig(w, h);
    mountRect = mount.getBoundingClientRect();
  }

  function resize(): void {
    const [w, h] = readMountSize();
    if (w === canvasWidth && h === canvasHeight) {
      resizeRig(w, h);
      mountRect = mount.getBoundingClientRect();
      return;
    }
    applySize(w, h);
    // setSize clears the canvas.
    draw();
  }

  applySize(...readMountSize());

  // The observer can run before the view window matches the new size, so it does not draw.
  const observer = new ResizeObserver(() => {
    const [w, h] = readMountSize();
    if (w !== canvasWidth || h !== canvasHeight) {
      applySize(w, h);
      return;
    }
    mountRect = mount.getBoundingClientRect();
  });
  observer.observe(mount);

  return {
    resize,
    rect: () => mountRect,
    dispose() {
      observer.disconnect();
    },
  };
}
