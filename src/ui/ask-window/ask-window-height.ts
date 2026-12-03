/** The Ask window page's own height: what its window must be to show it whole, whatever the window is now. */

import { type RefCallback, useLayoutEffect, useRef, useState } from "react";

export interface AskHeight {
  readonly element: HTMLElement | null;
  /** The page's box. */
  el: RefCallback<HTMLElement>;
  /** The box that scrolls when the window caps the page. */
  scroller: RefCallback<HTMLElement>;
  /** Each card's page; a scroll box keeps its size while its content grows, so each is watched too. */
  page: RefCallback<HTMLElement>;
}

function paddedHeight(mount: HTMLElement, contentHeight: number): number {
  const { paddingTop, paddingBottom } = getComputedStyle(mount);
  return Math.ceil(
    contentHeight + Number.parseFloat(paddingTop) + Number.parseFloat(paddingBottom),
  );
}

/**
 * Calls `report` with the page's natural height each time it changes while `shown` holds: its box,
 * plus what its scroll box cuts off, plus the mount's vertical padding.
 */
export function useAskHeight(deps: {
  mount: HTMLElement;
  shown: boolean;
  report(px: number): void;
}): AskHeight {
  const live = useRef({
    ...deps,
    el: null as HTMLElement | null,
    scroller: null as HTMLElement | null,
    reported: 0,
  });
  useLayoutEffect(() => {
    Object.assign(live.current, deps);
  });
  const [refs] = useState((): AskHeight => {
    function measure(): void {
      const { mount, el, scroller, shown, report } = live.current;
      if (!shown || !el || !scroller) return;
      const cut = scroller.scrollHeight - scroller.clientHeight;
      const px = paddedHeight(mount, el.offsetHeight + cut);
      if (px === live.current.reported) return;
      live.current.reported = px;
      report(px);
    }
    // Environments without ResizeObserver (jsdom) report nothing.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    const watch: RefCallback<HTMLElement> = (node) => {
      if (!node) return;
      observer?.observe(node);
      return () => observer?.unobserve(node);
    };
    return {
      get element() {
        return live.current.el;
      },
      el: (node) => {
        live.current.el = node;
        return watch(node);
      },
      scroller: (node) => {
        live.current.scroller = node;
      },
      page: watch,
    };
  });
  return refs;
}

/** Reports the fallback's height after the card page and its observer have unmounted. */
export function watchAskFallbackHeight(
  mount: HTMLElement,
  root: HTMLElement,
  report: (px: number) => void,
): () => void {
  if (typeof ResizeObserver !== "function") return () => {};
  let fallback: HTMLElement | null = null;
  const resize = new ResizeObserver(() => {
    if (fallback) report(paddedHeight(mount, fallback.offsetHeight));
  });
  function findFallback(): void {
    const next = root.querySelector<HTMLElement>(":scope > .yui-root-fallback");
    if (next === fallback) return;
    resize.disconnect();
    fallback = next;
    if (fallback) resize.observe(fallback);
  }
  const children = new MutationObserver(findFallback);
  children.observe(root, { childList: true });
  findFallback();
  return () => {
    children.disconnect();
    resize.disconnect();
  };
}
