/** Renders the edge fade classes for a scroll box from its measured overflow. */

import clsx from "clsx";
import { useState } from "react";
import { clippedEdges } from "./scroll-fade";

export function useScrollFade(className: string, opts?: { top?: boolean }) {
  const [edges, setEdges] = useState("");
  return {
    className: clsx(className, "yui-scroll-fade", edges),
    measure(el: HTMLElement) {
      const { above, below } = clippedEdges(el, opts);
      setEdges(clsx(below && "is-clipped", above && "is-clipped-above"));
    },
  };
}
