/** The capture status cue's state: Turn off, the 5 s Undo window, the 5 s noticing picture icon, and focus handoff. */

import type { createScreenshotSettings } from "../../settings/capture/screenshot-settings";
import type { NoticingLastPicture } from "./noticing-tell";
import type { StatusDisclosure } from "./status-disclosure";
import type { CaptureSegmentMode } from "./status-segments";

export type CaptureSettingsPort = Pick<
  ReturnType<typeof createScreenshotSettings>,
  "get" | "setEnabled" | "subscribe"
>;

export interface CaptureCue {
  /** Current capture segment mode derived from the setting, Undo window, and recent noticing picture. */
  mode(): CaptureSegmentMode;
  /** The recent noticing picture shown while mode() is "picture". */
  picture(): NoticingLastPicture | null;
  /** Records the latest picture the noticing model read; shows the quiet icon for the dwell duration. */
  notePicture(picture: NoticingLastPicture | null): void;
  /** True while the post-Turn-off Undo window is open. */
  inUndo(): boolean;
  /** Turns off every-message capture and opens the Undo window for the dwell duration. */
  turnOff(keyboard?: boolean): void;
  /** Restores every-message capture, ends the Undo window, and focuses the capture icon for keyboard presses. */
  undo(keyboard?: boolean): void;
  /** Ends the Undo window or picture dwell once its timer has elapsed and pointer and focus have both left. */
  onHoldReleased(): void;
  dispose(): void;
}

export function createCaptureCue(deps: {
  el: HTMLElement;
  settings: CaptureSettingsPort | undefined;
  disclosure: StatusDisclosure;
  readDwellMs: () => number;
  onChange: () => void;
}): CaptureCue {
  const { el, settings, disclosure, readDwellMs, onChange } = deps;
  let undoing = false;
  let dwellElapsed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let activePicture: NoticingLastPicture | null = null;
  let pictureDwellElapsed = false;
  let pictureTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSeenPictureAt: number | null | undefined;
  let disposed = false;

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function clearPictureTimer(): void {
    if (pictureTimer !== null) {
      clearTimeout(pictureTimer);
      pictureTimer = null;
    }
  }

  function endUndo(): void {
    clearTimer();
    if (!undoing) return;
    undoing = false;
    dwellElapsed = false;
    onChange();
  }

  function endPicture(): void {
    clearPictureTimer();
    if (activePicture === null) return;
    activePicture = null;
    pictureDwellElapsed = false;
    onChange();
  }

  function notePicture(picture: NoticingLastPicture | null): void {
    if (disposed) return;
    if (picture === null) {
      lastSeenPictureAt = null;
      clearPictureTimer();
      activePicture = null;
      pictureDwellElapsed = false;
      return;
    }
    if (picture.at === lastSeenPictureAt) return;
    lastSeenPictureAt = picture.at;
    const dwell = readDwellMs();
    if (Date.now() - picture.at >= dwell) return;
    clearPictureTimer();
    activePicture = picture;
    pictureDwellElapsed = false;
    pictureTimer = setTimeout(() => {
      pictureTimer = null;
      pictureDwellElapsed = true;
      if (!disposed && !disclosure.isHeld("capture")) endPicture();
    }, dwell);
  }

  function mode(): CaptureSegmentMode {
    if (undoing) return "turned_off";
    const state = settings?.get();
    if (state?.enabled) return state.source.kind === "front_window" ? "window" : "display";
    return activePicture ? "picture" : "off";
  }

  function turnOff(keyboard = false): void {
    if (!settings || disposed) return;
    clearTimer();
    undoing = true;
    dwellElapsed = false;
    timer = setTimeout(() => {
      timer = null;
      dwellElapsed = true;
      if (!disposed && !disclosure.isHeld("capture")) endUndo();
    }, readDwellMs());
    settings.setEnabled(false);
    disclosure.reveal("capture");
    if (keyboard) {
      el.querySelector<HTMLButtonElement>(
        '[data-status-seg="capture"] .yui-status__action',
      )?.focus();
    }
  }

  function undo(keyboard = false): void {
    if (!settings || disposed || !undoing) return;
    clearTimer();
    undoing = false;
    dwellElapsed = false;
    settings.setEnabled(true);
    if (keyboard) el.querySelector<HTMLButtonElement>('[data-status-btn="capture"]')?.focus();
  }

  function onHoldReleased(): void {
    if (disposed || disclosure.isHeld("capture")) return;
    if (undoing && dwellElapsed) endUndo();
    else if (activePicture && pictureDwellElapsed) endPicture();
  }

  const unsubscribe =
    settings?.subscribe(() => {
      if (disposed) return;
      if (undoing && settings.get().enabled) {
        clearTimer();
        undoing = false;
        dwellElapsed = false;
        if (!disclosure.isHeld("capture")) disclosure.close("capture");
      }
      onChange();
    }) ?? ((): void => {});

  return {
    mode,
    picture: () => activePicture,
    notePicture,
    inUndo: () => undoing,
    turnOff,
    undo,
    onHoldReleased,
    dispose(): void {
      disposed = true;
      clearTimer();
      clearPictureTimer();
      unsubscribe();
    },
  };
}
