/** The Ask window root's error boundary: a render that throws logs and leaves the page empty rather than tearing the root down. */

import { Component, type ReactNode } from "react";
import { createLogger } from "../../logger";

const log = createLogger("ask-window");

export class AskWindowBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    log.error("render_failed", { error: String(error) });
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
