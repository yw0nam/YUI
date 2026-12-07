/**
 * threads-window-settings — the Threads window's frame (its panel's screen rect in screen points),
 * whether its list is collapsed to the rail, the list's dragged width, and its terminals' font size.
 * Per device: never synced cross-window.
 */

import {
  createPersistedStore,
  isPlainObject,
  localStorageStore,
  type PersistedStorage,
} from "../persisted-store";

/** The smallest panel the window takes. */
export const THREADS_MIN_PANEL = { width: 360, height: 420 } as const;

/** The list's dragged width in px; the widest is also at most half the panel (list-splitter.ts). */
export const LIST_WIDTH_PX = { min: 220, max: 480 } as const;

/** The terminal font size in px; the default is `--yui-fs-body` (0.8125rem) at the 16px root. */
export const TERMINAL_FONT_PX = { min: 10, default: 13, max: 24 } as const;

export interface ThreadsWindowSettings {
  /** The panel's top-left; absent until the window first opened. */
  x?: number;
  y?: number;
  width: number;
  height: number;
  listCollapsed: boolean;
  /** The list's dragged width in px; absent for the default width. */
  listWidth?: number;
  /** Every terminal's font size; absent until the user changes it. */
  terminalFontSize?: number;
}

export type ThreadsWindowStorage = PersistedStorage<ThreadsWindowSettings>;

const DEFAULTS: ThreadsWindowSettings = { width: 880, height: 680, listCollapsed: false };

function parse(v: unknown): ThreadsWindowSettings | null {
  if (!isPlainObject(v)) return null;
  const { x, y, width, height, listCollapsed, listWidth, terminalFontSize } = v as Record<
    string,
    unknown
  >;
  const int = (n: unknown): n is number => Number.isInteger(n);
  if (!int(width) || !int(height) || typeof listCollapsed !== "boolean") return null;
  if (width < THREADS_MIN_PANEL.width || height < THREADS_MIN_PANEL.height) return null;
  // A list width or a font size out of its range is dropped alone; the frame stays.
  const list =
    int(listWidth) && listWidth >= LIST_WIDTH_PX.min && listWidth <= LIST_WIDTH_PX.max
      ? { listWidth }
      : {};
  const font =
    int(terminalFontSize) &&
    terminalFontSize >= TERMINAL_FONT_PX.min &&
    terminalFontSize <= TERMINAL_FONT_PX.max
      ? { terminalFontSize }
      : {};
  const rest = { width, height, listCollapsed, ...list, ...font };
  if (x === undefined && y === undefined) return rest;
  return int(x) && int(y) ? { x, y, ...rest } : null;
}

export function createThreadsWindowSettings(opts?: { storage?: ThreadsWindowStorage }) {
  const core = createPersistedStore<ThreadsWindowSettings>({
    storage: opts?.storage,
    defaults: DEFAULTS,
    parse,
    equals: (a, b) =>
      a.x === b.x &&
      a.y === b.y &&
      a.width === b.width &&
      a.height === b.height &&
      a.listCollapsed === b.listCollapsed &&
      a.listWidth === b.listWidth &&
      a.terminalFontSize === b.terminalFontSize,
  });

  return {
    get: core.get,

    /** Saves the panel's frame, its size floored at the minimum. */
    setFrame(frame: { x: number; y: number; width: number; height: number }): void {
      core.commit({
        ...core.current(),
        x: Math.round(frame.x),
        y: Math.round(frame.y),
        width: Math.max(THREADS_MIN_PANEL.width, Math.round(frame.width)),
        height: Math.max(THREADS_MIN_PANEL.height, Math.round(frame.height)),
      });
    },

    setListCollapsed(listCollapsed: boolean): void {
      core.commit({ ...core.current(), listCollapsed });
    },

    /** Saves the list's dragged width; null goes back to the default. */
    setListWidth(width: number | null): void {
      const { listWidth: _, ...rest } = core.current();
      core.commit(width === null ? rest : { ...rest, listWidth: Math.round(width) });
    },

    /** Every terminal's font size: the stored one, else the default. */
    terminalFontSize: (): number => core.get().terminalFontSize ?? TERMINAL_FONT_PX.default,

    setTerminalFontSize(terminalFontSize: number): void {
      core.commit({ ...core.current(), terminalFontSize });
    },
  };
}

export type ThreadsWindowSettingsStore = ReturnType<typeof createThreadsWindowSettings>;

/** localStorage-backed ThreadsWindowStorage adapter. Gracefully ignored where localStorage is unavailable. */
export function localStorageThreadsWindowStorage(key = "yui.threads-window"): ThreadsWindowStorage {
  return localStorageStore<ThreadsWindowSettings>(key);
}
