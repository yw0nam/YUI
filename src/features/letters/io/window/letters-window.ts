/**
 * A pet window's zero-privilege Letters window controller.
 *
 * The window opens hidden and waits for the page's height; the controller sizes and places it
 * beside her, shows it, then sends `enter`. It follows her while undragged, leaves on Step aside
 * and resumes the letter it showed, and enters again when a reloaded page reports ready.
 */

import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { ScreenRect } from "../../../../contract";
import { type BesideHer, createBesideHer } from "../../../../io/window/openers/beside-her";
import { createAppWindow } from "../../../../io/window/openers/create-app-window";
import { createSerialQueue } from "../../../../io/window/serial-queue";
import { createLogger } from "../../../../logger";
import { windowLabel } from "../../../../settings/preset/pet-windows";
import { isTauri } from "../../../../tauri-env";
import type { LettersBridge, LettersFrom, LettersSide } from "../bridge/letters-bridge";

const log = createLogger("letters-window");

export interface LettersWindowController {
  open(from: LettersFrom): void;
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

export function createLettersWindowController(deps: {
  presetId: string | null;
  rect(height: number): Promise<ScreenRect & { side: LettersSide }>;
  bridge: Pick<LettersBridge, "emitEnter" | "emitLeave" | "onOp">;
  away?: { get(): boolean; subscribe(cb: (hidden: boolean) => void): () => void };
}): LettersWindowController {
  const label = lettersWindowLabel(deps.presetId);
  const url =
    deps.presetId === null
      ? "letters.html"
      : `letters.html?preset=${encodeURIComponent(deps.presetId)}`;
  const queue = createSerialQueue();

  let live = false;
  let generation = 0;
  let pageReady = false;
  let pageHeight: number | null = null;
  let shown = false;
  let entered = false;
  let from: LettersFrom = "mark";
  let side: LettersSide = "right";
  let awayHidden = deps.away?.get() ?? false;
  let disposed = false;
  let beside: BesideHer | null = null;

  async function destroy(): Promise<void> {
    await (await windowOf(label))?.destroy();
  }

  function rectForHeight(): Promise<ScreenRect & { side: LettersSide }> {
    return deps.rect(pageHeight ?? 1).then((at) => {
      side = at.side;
      return at;
    });
  }

  // A window left by this pet window's previous page, such as before a reload, goes first.
  if (isTauri()) queue(destroy);

  function startBeside(): void {
    beside = createBesideHer({
      companion: () => windowOf(label),
      rect: rectForHeight,
      canFollow: () => live && !disposed && !awayHidden && pageHeight !== null,
      queue,
    });
  }

  function start(): void {
    if (live || disposed) return;
    live = true;
    const gen = ++generation;
    pageReady = false;
    pageHeight = null;
    shown = false;
    entered = false;
    startBeside();
    queue(async () => {
      if (!live || generation !== gen) return;
      try {
        const at = await deps.rect(1);
        if (!live || generation !== gen) return;
        side = at.side;
        const win = await createAppWindow(label, {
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
        if (!live || generation !== gen) {
          await win.destroy().catch(() => {});
          return;
        }
        beside?.created({ x: at.x, y: at.y });
      } catch (error) {
        if (live && generation === gen) {
          log.error("letters_window_open_failed", { label, error: String(error) });
          live = false;
          shown = false;
          beside?.dispose();
          beside = null;
        }
      }
    });
  }

  /** Places the window beside her for its current height, shows it and sends `enter`. */
  function show(resume: boolean): void {
    if (!live || awayHidden || pageHeight === null) return;
    const gen = generation;
    queue(async () => {
      if (!live || generation !== gen || awayHidden || pageHeight === null) return;
      const win = await windowOf(label);
      if (!win || !live || generation !== gen) return;
      const placedSide = await beside?.place();
      if (!placedSide) return;
      if (!live || generation !== gen || awayHidden) return;
      await win.show();
      if (!live || generation !== gen || awayHidden) return;
      shown = true;
      entered = true;
      deps.bridge.emitEnter(label, resume ? { side, from, resume: true } : { side, from });
    });
  }

  /** Resizes the shown window to its new height, keeping a dragged window's place. */
  function resizeForHeight(): void {
    if (!live || awayHidden || pageHeight === null) return;
    const gen = generation;
    queue(async () => {
      if (!live || generation !== gen || awayHidden || pageHeight === null) return;
      await beside?.resizeInPlace(async (frame) => {
        const at = await rectForHeight();
        return { x: frame.x, y: frame.y, width: at.width, height: at.height };
      });
    });
  }

  const offOp = deps.bridge.onOp((op) => {
    switch (op.op) {
      case "ready":
        if (!live) return;
        pageReady = true;
        if (shown) {
          deps.bridge.emitEnter(label, { side, from });
          return;
        }
        if (pageHeight !== null) show(false);
        break;
      case "height":
        if (!live || op.px <= 0) return;
        pageHeight = op.px;
        if (shown) resizeForHeight();
        else if (pageReady) show(false);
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
      if (shown) {
        shown = false;
        deps.bridge.emitLeave(label);
      }
      return;
    }
    if (!live || disposed) return;
    if (entered && pageHeight !== null) show(true);
    else if (pageReady && pageHeight !== null) show(false);
  });

  return {
    open(next) {
      if (disposed) return;
      from = next;
      if (!live) {
        start();
        return;
      }
      if (shown) {
        deps.bridge.emitEnter(label, { side, from });
        return;
      }
      if (!awayHidden && pageReady && pageHeight !== null) {
        show(entered);
      }
    },
    close() {
      if (!live) return;
      live = false;
      generation++;
      pageReady = false;
      pageHeight = null;
      shown = false;
      entered = false;
      beside?.dispose();
      beside = null;
      if (isTauri()) queue(destroy);
    },
    isOpen: () => live && shown,
    side: () => side,
    dispose() {
      if (disposed) return;
      disposed = true;
      offAway?.();
      offOp();
      if (live) {
        live = false;
        generation++;
        beside?.dispose();
        beside = null;
        if (isTauri()) queue(destroy);
      }
    },
  };
}
