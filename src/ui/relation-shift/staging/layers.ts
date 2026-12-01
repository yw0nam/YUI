/** Mounts the staging's two click-through layers in her pet window: behind her canvas and in front of it, under her UI. */
export function mountShiftLayers(deps: {
  root: HTMLElement;
  stage: HTMLElement;
  /** `.yui-ui`: the front layer sits right under it. */
  overlay: HTMLElement;
}): { behind: HTMLElement; front: HTMLElement; dispose(): void } {
  const layer = (side: "behind" | "front") => {
    const el = document.createElement("div");
    el.className = `yui-relation-shift yui-relation-shift--${side}`;
    el.setAttribute("aria-hidden", "true");
    return el;
  };
  const behind = layer("behind");
  const front = layer("front");
  deps.stage.prepend(behind);
  deps.root.insertBefore(front, deps.overlay.parentElement === deps.root ? deps.overlay : null);
  return {
    behind,
    front,
    dispose() {
      behind.remove();
      front.remove();
    },
  };
}
