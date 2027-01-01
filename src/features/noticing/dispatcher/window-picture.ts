/** The front-window picture a settled moment may send: capture, shrink, keep for its turn and drop. */

import type { InputContext } from "../../../contract";
import { decodeJpeg, encodeJpeg } from "../../../io/image/jpeg-codec";
import type { ScreenCaptureResult } from "../../../io/window/capture/screenshot-context";
import type { Logger } from "../../../logger";
import { normalizeTitle } from "../../../settings/noticing/title-normalize";
import type { NoticingLastPicture } from "../../../ui/chips/noticing-tell";
import type { WindowNow } from "./moments";

const SMALL_EDGE = 768;

export interface WindowPicture {
  app: string;
  title: string;
  small: string;
  large: string;
}

export interface WindowPictureDeps {
  capture: () => Promise<ScreenCaptureResult>;
  now: () => number;
  pictureIntervalMs: () => number;
  log: Logger;
}

/** The block her agent's turn reads; its pixels are the large picture. */
export function windowPictureScreenshot(
  picture: WindowPicture,
): NonNullable<InputContext["screenshot"]> {
  return {
    enabled: true,
    source: { kind: "front_window" },
    window: { app: picture.app, ...(picture.title === "" ? {} : { title: picture.title }) },
    data_url: picture.large,
  };
}

const pairOf = (window: WindowNow): string => `${window.app}\n${normalizeTitle(window.title)}`;

function smallOf(large: string, bitmap: ImageBitmap): string {
  const longEdge = Math.max(bitmap.width, bitmap.height);
  if (longEdge <= SMALL_EDGE) {
    bitmap.close();
    return large;
  }
  const scale = SMALL_EDGE / longEdge;
  return encodeJpeg(
    bitmap,
    Math.max(1, Math.round(bitmap.width * scale)),
    Math.max(1, Math.round(bitmap.height * scale)),
  );
}

export function createWindowPicture(deps: WindowPictureDeps) {
  const readAt = new Map<string, number>();
  const listeners = new Set<() => void>();
  let slot: { seqId: number; picture: WindowPicture } | null = null;
  let lastPicture: NoticingLastPicture | null = null;

  function notify(): void {
    for (const cb of listeners) cb();
  }

  function logPicture(taken: boolean, reason?: string): void {
    deps.log.warn("window_picture", { taken, ...(reason === undefined ? {} : { reason }) });
  }

  return {
    get lastPicture(): NoticingLastPicture | null {
      return lastPicture;
    },
    async take(window: WindowNow): Promise<WindowPicture | null> {
      const readAtMs = readAt.get(pairOf(window));
      if (readAtMs !== undefined && deps.now() - readAtMs < deps.pictureIntervalMs()) {
        logPicture(false, "recent");
        return null;
      }
      let result: ScreenCaptureResult;
      try {
        result = await deps.capture();
      } catch {
        logPicture(false, "capture_failed");
        return null;
      }
      if (!result.ok) {
        logPicture(false, result.reason);
        return null;
      }
      const captured = result.window;
      if (
        captured === undefined ||
        captured.app !== window.app ||
        (captured.title ?? "") !== window.title
      ) {
        logPicture(false, "another_window");
        return null;
      }
      try {
        const bitmap = await decodeJpeg(result.data_url);
        const small = smallOf(result.data_url, bitmap);
        logPicture(true);
        return { app: captured.app, title: captured.title ?? "", small, large: result.data_url };
      } catch {
        logPicture(false, "encode_failed");
        return null;
      }
    },
    read(picture: WindowPicture): void {
      const at = deps.now();
      readAt.set(pairOf(picture), at);
      lastPicture = { app: picture.app, at };
      notify();
    },
    keep(seqId: number, picture: WindowPicture): void {
      slot = { seqId, picture };
    },
    pictureFor(seqId: number | undefined): WindowPicture | null {
      if (seqId === undefined || slot?.seqId !== seqId) return null;
      const picture = slot.picture;
      slot = null;
      return picture;
    },
    drop(): void {
      slot = null;
    },
    forget(): void {
      slot = null;
      readAt.clear();
      if (lastPicture !== null) {
        lastPicture = null;
        notify();
      }
    },
    subscribe(cb: () => void): () => void {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
}

export type WindowPictureStore = ReturnType<typeof createWindowPicture>;
