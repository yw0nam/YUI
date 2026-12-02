/** Mounts a window's React root inside one error boundary. */
// concept-owner: react-root

import { createElement, type ErrorInfo, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "react-error-boundary";
import { createLogger } from "../../logger";
import { describe, RootFallback } from "./root-fallback";

const log = createLogger("mount-react-root");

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
      createElement(
        ErrorBoundary,
        {
          fallbackRender: ({ error }) =>
            options.title === undefined
              ? null
              : createElement(RootFallback, { error, title: options.title, head: options.head }),
          onError: (error: unknown, info: ErrorInfo) =>
            log.error("render_failed", {
              root: options.name,
              error: describe(error),
              componentStack: info.componentStack,
            }),
        },
        element,
      ),
    ),
  );
  return { unmount: () => root.unmount() };
}
