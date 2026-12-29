/** A foreign app's window as a push target: its frame, the native check, and x-only moves. */

import type { WindowRect } from "../../../../contract";
import type { ForeignWindowCheck, PushTargetWindow } from "./find-target";

/** The native calls a foreign target needs. */
export interface ForeignWindowPorts {
  check(pid: number, windowNumber: number): Promise<ForeignWindowCheck>;
  /** True when the move was written, false when the app was busy. Rejects when refused or gone. */
  move(pid: number, windowNumber: number, x: number): Promise<boolean>;
  bounds(windowNumber: number): Promise<WindowRect | null>;
}

export function createForeignWindow(
  ports: ForeignWindowPorts,
  pid: number,
  windowNumber: number,
): PushTargetWindow {
  // isFocused and isFullscreen are asked together at the contact; both share one check call.
  let inflight: Promise<ForeignWindowCheck> | null = null;
  const check = (): Promise<ForeignWindowCheck> => {
    if (inflight === null) {
      inflight = ports.check(pid, windowNumber).finally(() => {
        inflight = null;
      });
    }
    return inflight;
  };
  return {
    async frame() {
      const rect = await ports.bounds(windowNumber);
      if (rect === null) throw new Error("window gone");
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    },
    moveTo: (x) => ports.move(pid, windowNumber, x),
    isFocused: async () => (await check()) === "in_use",
    isFullscreen: async () => (await check()) === "fixed",
  };
}
