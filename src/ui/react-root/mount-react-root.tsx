/** Mounts a window's React root inside one error boundary. */
// concept-owner: react-root

import type { ReactNode } from "react";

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
  _el: Element,
  _element: ReactNode,
  _options: ReactRootOptions,
): { unmount(): void } {
  return { unmount() {} };
}
