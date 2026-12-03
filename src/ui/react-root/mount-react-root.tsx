/** Mounts a React root inside one error boundary; a window may hold several. */
// concept-owner: react-root

import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { RenderBoundary } from "./render-boundary";

export interface ReactRootOptions {
  /** Names the root in the render_failed log line. */
  name: string;
  /** i18n key of the fallback's title; without one the root shows nothing after a render error. */
  title?: string;
  /** Drawn above the fallback body: a window head that keeps a frameless window movable and closable. */
  head?: ReactNode;
}

/** Mounts `element` into `el` inside one error boundary, rendered at once (flushSync). */
export function mountReactRoot(
  el: Element,
  element: ReactNode,
  options: ReactRootOptions,
): { unmount(): void } {
  const root = createRoot(el);
  flushSync(() =>
    root.render(
      <RenderBoundary name={options.name} title={options.title} head={options.head}>
        {element}
      </RenderBoundary>,
    ),
  );
  return { unmount: () => root.unmount() };
}
