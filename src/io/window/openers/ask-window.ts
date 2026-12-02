/**
 * A pet window's Ask window: created beside her once a card waits, sent the open cards once it
 * reports ready, sized and placed by the height it reports, and destroyed when no card waits.
 */

import type { ScreenRect } from "../../../contract";
import { createLogger } from "../../../logger";
import { windowLabel } from "../../../settings/preset/pet-windows";
import { isTauri } from "../../../tauri-env";
import type { AskBridge, AskFrames } from "../../bridge/ask/ask-bridge";
import { createSerialQueue } from "../serial-queue";
import { createReadyWindowController } from "./ready-window";

const log = createLogger("ask-window");

export interface AskWindowController {
  /** Opens the window on the first call, and shows it these frames once it is ready. */
  send(frames: AskFrames): void;
  /** Shows the window hidden by 나중에; it may take focus. */
  show(): void;
  hide(): void;
  /** Destroys the window, or cancels an open still pending. */
  close(): void;
  /** Sizes and places the window for its content height. */
  resize(px: number): void;
  /** True from the first `send` until `close`. */
  isOpen(): boolean;
  /** Calls `cb` with true once the window shows its cards, and false once hidden, closed, or failed to open. */
  onShown(cb: (shown: boolean) => void): () => void;
  dispose(): void;
}

/** The Ask window's label: "ask" beside main, `ask-<id>` beside a bound pet window. */
export const askWindowLabel = (presetId: string | null): string =>
  presetId === null ? "ask" : windowLabel("ask", presetId);

async function windowOf(label: string) {
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  return WebviewWindow.getByLabel(label);
}

export function createAskWindowController(deps: {
  presetId: string | null;
  /** The window's box for a content height, beside her pet window. */
  rect(height: number): Promise<ScreenRect>;
  bridge: Pick<AskBridge, "emitFrames" | "onOp">;
}): AskWindowController {
  const label = askWindowLabel(deps.presetId);
  const url =
    deps.presetId === null ? "ask.html" : `ask.html?preset=${encodeURIComponent(deps.presetId)}`;
  const queue = createSerialQueue();
  const listeners = new Set<(shown: boolean) => void>();
  let ready: { open(frames: AskFrames): void; dispose(): void } | null = null;
  let shown = false;
  let later = false;

  function notify(next: boolean): void {
    if (shown === next) return;
    shown = next;
    for (const cb of listeners) cb(next);
  }

  function failed(error: unknown): void {
    log.error("ask_window_open_failed", { label, error: String(error) });
    close();
  }

  /** Creates the window at its place for no content; a window created after its close is destroyed. */
  function create(life: object): void {
    void (async () => {
      const at = await deps.rect(1);
      const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
      // Created shown without focus: a transparent window draws nothing until its cards arrive.
      const win = new WebviewWindow(label, {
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
        // The first click into the unfocused window lands as well as focusing it (macOS).
        acceptFirstMouse: true,
      });
      void win.once("tauri://error", (event) => {
        if (ready === life) failed(event.payload);
      });
      void win.once("tauri://created", () => {
        if (ready !== life) void win.destroy();
      });
    })().catch((error) => {
      if (ready === life) failed(error);
    });
  }

  function close(): void {
    if (!ready) return;
    ready.dispose();
    ready = null;
    later = false;
    notify(false);
    queue(async () => {
      await (await windowOf(label))?.destroy();
    });
  }

  return {
    send(frames) {
      if (!isTauri()) return;
      if (!ready) {
        const life = createReadyWindowController<AskFrames>({
          label,
          create: () => create(life),
          emitOpen: (request) => deps.bridge.emitFrames(label, request),
          onReady: (cb) => deps.bridge.onOp((op) => op.op === "ready" && cb()),
          onError: failed,
        });
        ready = life;
      }
      ready.open(frames);
    },
    show() {
      if (!ready) return;
      later = false;
      queue(async () => {
        await (await windowOf(label))?.show();
        notify(true);
      });
    },
    hide() {
      if (!ready) return;
      later = true;
      notify(false);
      queue(async () => {
        await (await windowOf(label))?.hide();
      });
    },
    close,
    resize(px) {
      if (!ready || !Number.isFinite(px) || px <= 0) return;
      queue(async () => {
        const win = await windowOf(label);
        if (!win) return;
        const { LogicalPosition, LogicalSize } = await import("@tauri-apps/api/dpi");
        const at = await deps.rect(px);
        await win.setSize(new LogicalSize(at.width, at.height));
        await win.setPosition(new LogicalPosition(at.x, at.y));
        if (ready && !later) notify(true);
      });
    },
    isOpen: () => ready !== null,
    onShown(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose() {
      close();
      listeners.clear();
    },
  };
}
