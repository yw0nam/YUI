/** A foreign app's window as a push target: its frame, the native check, and x-only moves. */

import type { WindowRect } from "../../../../contract";
import type { ForeignWindowCheck, PushTargetWindow } from "./find-target";

/** The native calls a foreign target needs. */
export interface ForeignWindowPorts {
  /** Whether the other-apps switch is on, read at the contact. */
  enabled(): boolean;
  /** Whether the app is on the Excluded apps list, read at the contact. */
  excluded(app: string): boolean;
  check(pid: number, windowNumber: number): Promise<ForeignWindowCheck>;
  /** Moves the window sideways from the last read `fromX` to `x`; rejects when refused, moved or gone. */
  move(pid: number, windowNumber: number, fromX: number, x: number): Promise<void>;
  bounds(windowNumber: number): Promise<WindowRect | null>;
}

export function createForeignWindow(
  ports: ForeignWindowPorts,
  pid: number,
  windowNumber: number,
  app: string,
): PushTargetWindow {
  let lastX = 0;
  return {
    async frame() {
      const rect = await ports.bounds(windowNumber);
      if (rect === null) throw new Error("window gone");
      lastX = rect.x;
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    },
    moveTo: (x) => ports.move(pid, windowNumber, lastX, x),
    async blockedReason(idle) {
      if (!ports.enabled()) return "disabled";
      if (ports.excluded(app)) return "excluded";
      const verdict = await ports.check(pid, windowNumber);
      if (verdict === "fixed") return "fixed";
      return verdict === "in_use" && idle ? "in_use" : null;
    },
  };
}
