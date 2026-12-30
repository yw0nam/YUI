/** Canvas size — sizes the renderer and rig to the mount, draws on change, reads its rect live. */

export interface CanvasSizeDeps {
  mount: HTMLElement;
  setSize: (w: number, h: number) => void;
  resizeRig: (w: number, h: number) => void;
  draw: () => void;
}

export interface CanvasSize {
  /** Applies the mount's size to the camera, and sets and draws the canvas when the size is new. */
  resize(): void;
  /**
   * Stages `applyFraming` for the resize `resizeWindow` makes, applied when the new canvas
   * size arrives and again when the resize settles, drawing her. A newer call replaces it.
   */
  resizeWith(applyFraming: () => void, resizeWindow: () => Promise<void>): Promise<void>;
  /** Resizes to the mount and draws her at the current size. */
  redraw(): void;
  /** The mount's viewport-relative rect. */
  rect(): DOMRect;
  dispose(): void;
}

export function createCanvasSize(deps: CanvasSizeDeps): CanvasSize {
  const { mount, setSize, resizeRig, draw } = deps;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let stagedFraming: (() => void) | null = null;

  function readMountSize(): [number, number] {
    return [mount.clientWidth || 1, mount.clientHeight || 1];
  }

  function applySize(w: number, h: number): void {
    setSize(w, h);
    canvasWidth = w;
    canvasHeight = h;
    resizeRig(w, h);
  }

  function fitMount(): boolean {
    const [w, h] = readMountSize();
    if (w === canvasWidth && h === canvasHeight) return false;
    stagedFraming?.();
    applySize(w, h);
    // setSize clears the canvas.
    draw();
    return true;
  }

  function resize(): void {
    if (fitMount()) return;
    const [w, h] = readMountSize();
    resizeRig(w, h);
  }

  async function resizeWith(
    applyFraming: () => void,
    resizeWindow: () => Promise<void>,
  ): Promise<void> {
    stagedFraming = applyFraming;
    try {
      await resizeWindow();
    } finally {
      if (stagedFraming === applyFraming) {
        stagedFraming = null;
        applyFraming();
        resize();
      }
    }
  }

  applySize(...readMountSize());

  const observer = new ResizeObserver(() => {
    fitMount();
  });
  observer.observe(mount);

  function redraw(): void {
    if (!fitMount()) draw();
  }

  return {
    resize,
    resizeWith,
    redraw,
    rect: () => mount.getBoundingClientRect(),
    dispose() {
      observer.disconnect();
    },
  };
}
