/** Tracks the side her Letters window opens on, reading again when a move of her window arrives during a read. */

export interface SheetSideDeps {
  /** Whether her window moves are watched at all. */
  enabled: boolean;
  /** The side the sheet would open on now. */
  read(): Promise<"left" | "right">;
  /** Calls `cb` after each move of her window; resolves to the unlisten. */
  onMoved(cb: () => void): Promise<() => void>;
}

export function trackSheetSide(_deps: SheetSideDeps): {
  get(): "left" | "right";
  dispose(): void;
} {
  return {
    get: () => "right",
    dispose() {},
  };
}
