/**
 * A pet window's zero-privilege Letters window controller.
 *
 * The window is created hidden; the page's height and ready signal size and place it beside her,
 * show it and send `enter`. It follows her while undragged, leaves on Step aside and resumes the
 * letter it showed, enters again on a reload, and plays its 140 ms exit before it is destroyed.
 */

import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { ScreenRect } from "../../../../contract";
import { type BesideHer, createBesideHer } from "../../../../io/window/openers/beside-her";
import { createAppWindow } from "../../../../io/window/openers/create-app-window";
import { destroyAndWait } from "../../../../io/window/openers/ready-window";
import { createSerialQueue } from "../../../../io/window/serial-queue";
import { createLogger } from "../../../../logger";
import { windowLabel } from "../../../../settings/preset/pet-windows";
import { isTauri } from "../../../../tauri-env";
import type { LettersBridge, LettersSide } from "../bridge/letters-bridge";

const log = createLogger("letters-window");

/** The page's exit (`--yui-dur-fast`) before the window is destroyed. */
const EXIT_MS = 140;
/** The sheet's tallest report at 100% text, so the hidden page is measured without being cut. */
const BOOT_HEIGHT_PX = 548;
/** Wait bound for the page to report ready and its height. */
const PRESENT_TIMEOUT_MS = 5_000;

export interface LettersWindowController {
  open(): void;
  close(): void;
  isOpen(): boolean;
  side(): LettersSide;
  dispose(): void;
}

/** The Letters window's label: "letters" beside main, `letters-<id>` beside a bound pet window. */
export const lettersWindowLabel = (presetId: string | null): string =>
  presetId === null ? "letters" : windowLabel("letters", presetId);

function windowOf(label: string) {
  return WebviewWindow.getByLabel(label);
}

type Phase = "closed" | "opening" | "open" | "closing";

export function createLettersWindowController(deps: {
  presetId: string | null;
  rect(height: number): Promise<ScreenRect & { side: LettersSide }>;
  rectInPlace(frame: ScreenRect, height: number): Promise<ScreenRect>;
  bridge: Pick<LettersBridge, "emitEnter" | "emitLeave" | "onOp">;
  away?: { get(): boolean; subscribe(cb: (hidden: boolean) => void): () => void };
}): LettersWindowController {
  const label = lettersWindowLabel(deps.presetId);
  const url =
    deps.presetId === null
      ? "letters.html"
      : `letters.html?preset=${encodeURIComponent(deps.presetId)}`;
  const queue = createSerialQueue();

  let phase: Phase = "closed";
  let win: WebviewWindow | null = null;
  let ready = false;
  let height: number | null = null;
  // Under Step aside: the sheet left and will enter again with `resume` when she returns.
  let resume = false;
  let side: LettersSide = "right";
  let awayHidden = deps.away?.get() ?? false;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  let bootTimer: ReturnType<typeof setTimeout> | undefined;
  let beside: BesideHer | null = null;
  let disposed = false;

  function releaseBeside(): void {
    beside?.dispose();
    beside = null;
  }

  function clearExit(): void {
    if (exitTimer !== undefined) {
      clearTimeout(exitTimer);
      exitTimer = undefined;
    }
  }

  function clearBoot(): void {
    if (bootTimer !== undefined) {
      clearTimeout(bootTimer);
      bootTimer = undefined;
    }
  }

  function rectForHeight(): Promise<ScreenRect & { side: LettersSide }> {
    return deps.rect(height ?? 1).then((at) => {
      side = at.side;
      return at;
    });
  }

  function ensureBeside(): void {
    if (beside || disposed) return;
    beside = createBesideHer({
      companion: () => windowOf(label),
      rect: rectForHeight,
      canFollow: () =>
        !disposed && (phase === "opening" || phase === "open") && !awayHidden && height !== null,
      isLive: () => !disposed && (phase === "opening" || phase === "open"),
      queue,
    });
  }

  function destroyWindow(target: WebviewWindow | null): void {
    if (!target || !isTauri()) return;
    queue(() => destroyAndWait(target, label));
  }

  // A window left by this pet window's previous page, such as before a reload, goes first.
  if (isTauri()) {
    queue(async () => {
      const existing = await windowOf(label);
      if (existing) await destroyAndWait(existing, label);
    });
  }

  async function createWindow(): Promise<void> {
    if (phase !== "opening" || win) return;
    let created: WebviewWindow | null = null;
    try {
      const existing = await windowOf(label);
      if (existing) await destroyAndWait(existing, label);
      if (phase !== "opening" || win) return;
      const at = await deps.rect(BOOT_HEIGHT_PX);
      if (phase !== "opening" || win) return;
      side = at.side;
      created = await createAppWindow(label, {
        url,
        title: "YUI",
        x: at.x,
        y: at.y,
        width: at.width,
        height: at.height,
        resizable: false,
        decorations: false,
        transparent: true,
        shadow: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        focus: false,
        acceptFirstMouse: true,
        visible: false,
      });
      if (phase !== "opening" || win) {
        await destroyAndWait(created, label);
        return;
      }
      win = created;
      bootTimer = setTimeout(() => {
        bootTimer = undefined;
        if (phase !== "opening" || win !== created) return;
        log.error("letters_window_boot_timeout", { label });
        phase = "closed";
        resume = false;
        ready = false;
        height = null;
        win = null;
        releaseBeside();
        destroyWindow(created);
      }, PRESENT_TIMEOUT_MS);
      present();
    } catch (error) {
      if (created) await destroyAndWait(created, label).catch(() => {});
      if (phase === "opening") {
        log.error("letters_window_open_failed", { label, error: String(error) });
        phase = "closed";
      }
    }
  }

  function mayPresent(): boolean {
    if (!win || !ready || height === null || awayHidden) return false;
    if (phase === "closed" || phase === "closing") return false;
    if (phase === "open" && !resume) return false;
    return true;
  }

  /** Places the window beside her unless it is dragged, shows it and sends `enter`. */
  function present(): void {
    if (!mayPresent() || !win) return;
    const target = win;
    queue(async () => {
      try {
        if (!mayPresent() || win !== target) return;
        ensureBeside();
        // A dragged window stays where the user left it.
        await beside?.place();
        if (!mayPresent() || win !== target) return;
        await target.show();
        if (!mayPresent() || win !== target) return;
        const resuming = phase === "open";
        phase = "open";
        resume = false;
        clearBoot();
        beside?.listen();
        deps.bridge.emitEnter(label, resuming ? { side, resume: true } : { side });
      } catch (error) {
        log.error("letters_window_present_failed", { label, error: String(error) });
        if (win === target) {
          phase = "closed";
          resume = false;
          ready = false;
          height = null;
          win = null;
          releaseBeside();
          clearBoot();
          await destroyAndWait(target, label).catch((cause) =>
            log.warn("letters_window_destroy_failed", { label, error: String(cause) }),
          );
        }
      }
    });
  }

  /** Resizes the shown window to its new height, keeping a dragged window's place. */
  function resizeForHeight(): void {
    if (!win || phase !== "open" || awayHidden || height === null) return;
    const target = win;
    const wanted = height;
    queue(async () => {
      if (win !== target || phase !== "open" || awayHidden || height === null) return;
      ensureBeside();
      await beside?.resizeInPlace((frame) => deps.rectInPlace(frame, wanted));
    });
  }

  const offOp = deps.bridge.onOp((op) => {
    switch (op.op) {
      case "ready":
        if (phase === "closed") return;
        if (ready) {
          if (phase === "open" && !awayHidden) deps.bridge.emitEnter(label, { side });
          return;
        }
        ready = true;
        present();
        break;
      case "height":
        if (phase === "closed") return;
        height = op.px;
        if (phase === "open" && !awayHidden) resizeForHeight();
        else present();
        break;
      case "read":
      case "throw_away":
      case "close":
      case "open_things":
        break;
    }
  });

  const offAway = deps.away?.subscribe((hidden) => {
    awayHidden = hidden;
    if (hidden) {
      if (phase === "open" && !resume) {
        deps.bridge.emitLeave(label);
        resume = true;
      }
      return;
    }
    if (disposed) return;
    if (phase === "opening" || (phase === "open" && resume)) present();
  });

  return {
    open() {
      if (disposed) return;
      if (phase === "open") {
        if (!awayHidden) {
          resume = false;
          deps.bridge.emitEnter(label, { side });
        }
        return;
      }
      if (phase === "closing") {
        clearExit();
        resume = false;
        if (awayHidden) {
          phase = "opening";
        } else {
          phase = "open";
          ensureBeside();
          deps.bridge.emitEnter(label, { side });
        }
        return;
      }
      if (phase === "opening") return;
      phase = "opening";
      queue(createWindow);
    },
    close() {
      if (phase === "opening") {
        clearBoot();
        phase = "closed";
        ready = false;
        height = null;
        resume = false;
        releaseBeside();
        const target = win;
        win = null;
        destroyWindow(target);
        return;
      }
      if (phase !== "open") return;
      if (!awayHidden) deps.bridge.emitLeave(label);
      phase = "closing";
      resume = false;
      clearExit();
      exitTimer = setTimeout(() => {
        exitTimer = undefined;
        if (phase !== "closing") return;
        phase = "closed";
        const target = win;
        win = null;
        ready = false;
        height = null;
        releaseBeside();
        destroyWindow(target);
      }, EXIT_MS);
    },
    isOpen: () => phase === "open" && !awayHidden,
    side: () => side,
    dispose() {
      if (disposed) return;
      disposed = true;
      offAway?.();
      offOp();
      clearExit();
      clearBoot();
      phase = "closed";
      resume = false;
      ready = false;
      height = null;
      releaseBeside();
      const target = win;
      win = null;
      destroyWindow(target);
    },
  };
}
