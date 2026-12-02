/** The Ask window page's own height: what its window must be to show it whole, whatever the window is now. */

/**
 * Calls `report` with the page's natural height — its box, plus what its scroll box cuts off, plus
 * the mount's vertical padding — each time it changes while `shown` holds. Each page's box is
 * watched through `observe`, since a scroll box keeps its size while its content grows.
 */
export function watchAskHeight(deps: {
  mount: HTMLElement;
  el: HTMLElement;
  scroller: HTMLElement;
  shown(): boolean;
  report(px: number): void;
}): { observe(page: HTMLElement): void; unobserve(page: HTMLElement): void; dispose(): void } {
  let reported = 0;
  function measure(): void {
    if (!deps.shown()) return;
    const { paddingTop, paddingBottom } = getComputedStyle(deps.mount);
    const cut = deps.scroller.scrollHeight - deps.scroller.clientHeight;
    const px = Math.ceil(
      deps.el.offsetHeight + cut + Number.parseFloat(paddingTop) + Number.parseFloat(paddingBottom),
    );
    if (px === reported) return;
    reported = px;
    deps.report(px);
  }
  // Environments without ResizeObserver (jsdom) report nothing.
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
  observer?.observe(deps.el);
  return {
    observe: (page) => observer?.observe(page),
    unobserve: (page) => observer?.unobserve(page),
    dispose: () => observer?.disconnect(),
  };
}
