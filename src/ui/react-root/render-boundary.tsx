/** The error boundary a React root or a part of one renders in: a titled fallback, and one render_failed line. */

import type { ReactNode } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { createLogger } from "../../logger";
import { describe, RootFallback } from "./root-fallback";

const log = createLogger("mount-react-root");

interface RenderBoundaryProps {
  /** Names the boundary's render_failed line. */
  name: string;
  /** i18n key of the fallback's title; without one the boundary shows nothing after a render error. */
  title?: string;
  /** Drawn above the fallback body: a window head that keeps a frameless window movable and closable. */
  head?: ReactNode;
  /** Resets the caught error when one of these changes. */
  resetKeys?: unknown[];
  children: ReactNode;
}

export function RenderBoundary({ name, title, head, resetKeys, children }: RenderBoundaryProps) {
  return (
    <ErrorBoundary
      fallbackRender={({ error }) =>
        title === undefined ? null : <RootFallback error={error} title={title} head={head} />
      }
      onError={(error, info) =>
        log.error("render_failed", {
          root: name,
          error: describe(error),
          componentStack: info.componentStack,
        })
      }
      resetKeys={resetKeys}
    >
      {children}
    </ErrorBoundary>
  );
}
