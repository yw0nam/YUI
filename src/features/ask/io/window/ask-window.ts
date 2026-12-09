/**
 * A pet window's Ask window: created beside her once a card waits, sent the open cards once it
 * reports ready, sized and placed by the height it reports, then told to play its entrance; when
 * no card waits it plays its exit and is destroyed. A window the user drags stays where they put
 * it until it closes.
 */

import type { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { ScreenRect } from "../../../../contract";
import { screenWindow } from "../../../../io/window/geometry/tauri-frame-window";
import { createReadyWindowController } from "../../../../io/window/openers/ready-window";
import { createSerialQueue } from "../../../../io/window/serial-queue";
import { createLogger } from "../../../../logger";
import { windowLabel } from "../../../../settings/preset/pet-windows";
import { isTauri } from "../../../../tauri-env";
import type { AskBridge, AskFrames } from "../bridge/ask-bridge";

const log = createLogger("ask-window");

/** The page's exit, `--yui-dur`, which the window waits out before it goes. */
const EXIT_MS = 200;

/** Allows over twice the measured webview boot time before unblocking native teardown. */
const CREATE_WAIT_MS = 1000;

async function waitForCreate(win: WebviewWindow): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners: Promise<() => void>[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Ask webview creation timed out")), CREATE_WAIT_MS);
      listeners.push(
        win.once("tauri://error", (event) => reject(event.payload)),
        win.once("tauri://created", () => resolve()),
      );
      void Promise.all(listeners).catch(reject);
    });
  } finally {
    clearTimeout(timer);
    for (const listener of listeners)
      void listener.then(
        (off) => off(),
        () => {},
      );
  }
}

export interface AskWindowController {
  /** Creates the transparent window without sending cards. */
  prepare(): void;
  /** Opens the window on the first call, and shows it these frames once it is ready. */
  send(frames: AskFrames): void;
  /** Shows the window hidden by 나중에; it may take focus. */
  show(): void;
  hide(): void;
  /** Plays the window's exit and destroys it, or cancels an open still pending. */
  close(): void;
  /** Sizes and places the window for its content height. */
  resize(px: number): void;
  /** True from the first `prepare` or `send` until the window goes. */
  isOpen(): boolean;
  /** The side of her the window was last placed on. */
  side(): "left" | "right";
  /** Computes the window's box beside her now and stores its side, placing nothing; resolves that side. */
  resolveSide(): Promise<"left" | "right">;
  /** Calls `cb` with true once the window shows its cards, and false once hidden, closed, or failed to open. */
  onShown(cb: (shown: boolean) => void): () => void;
  /** Destroys the window at once. */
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
  /** The window's box for a content height beside her pet window, and the side of her it sits on. */
  rect(height: number): Promise<ScreenRect & { side: "left" | "right" }>;
  bridge: Pick<AskBridge, "emitFrames" | "emitEnter" | "onOp">;
  /** Her Step aside state: the window waits while hidden and shows a held card again on Resume. */
  away?: { get(): boolean; subscribe(cb: (hidden: boolean) => void): () => void };
}): AskWindowController {
  const label = askWindowLabel(deps.presetId);
  const url =
    deps.presetId === null ? "ask.html" : `ask.html?preset=${encodeURIComponent(deps.presetId)}`;
  const queue = createSerialQueue();
  const listeners = new Set<(shown: boolean) => void>();
  let ready: ReturnType<typeof createReadyWindowController<AskFrames>> | null = null;
  let shown = false;
  let later = false;
  let side: "left" | "right" = "right";
  let name = "";
  // The screen point this open's placement last put the window at, so a resize can tell the user moved it.
  let placed: { x: number; y: number } | null = null;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  /** The last send carried a card, so a Resume has something to show. */
  let holds = false;
  let awayHidden = deps.away?.get() ?? false;
  // A window left by this pet window's previous page, such as before a reload, goes first.
  if (isTauri()) queue(destroy);

  function notify(next: boolean): void {
    if (shown === next) return;
    shown = next;
    for (const cb of listeners) cb(next);
  }

  const offAway = deps.away?.subscribe((hidden) => {
    awayHidden = hidden;
    if (hidden) {
      // The shell hides her companions with her; the chip learns it is not on screen.
      if (shown) notify(false);
      return;
    }
    if (!ready || !holds || later || shown) return;
    queue(async () => {
      const win = await windowOf(label);
      if (!win) return;
      await win.show();
      // The page only plays its entrance on this event, as the first show's card does.
      deps.bridge.emitEnter(label, side);
      notify(true);
    });
  });

  function failed(error: unknown): void {
    log.error("ask_window_open_failed", { label, error: String(error) });
    end();
  }

  async function destroy(): Promise<void> {
    await (await windowOf(label))?.destroy();
  }

  /** Forgets the window and destroys it at once. */
  function end(): void {
    clearTimeout(leaving);
    leaving = undefined;
    if (!ready) return;
    ready.dispose();
    ready = null;
    later = false;
    placed = null;
    // A window that never showed still ends its listeners.
    shown = false;
    for (const cb of listeners) cb(false);
    queue(destroy);
  }

  /** Creates the window at its place for no content. */
  function create(life: object): void {
    queue(async () => {
      try {
        const at = await deps.rect(1);
        const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
        if (ready !== life) return;
        side = at.side;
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
        await waitForCreate(win);
        // A window born while she is away starts hidden too.
        if (awayHidden) {
          await win
            .hide()
            .catch((error) => log.warn("ask_window_hide_failed", { label, error: String(error) }));
        }
      } catch (error) {
        if (ready === life) failed(error);
      }
    });
  }

  function prepare(): void {
    if (!isTauri() || ready) return;
    const life = createReadyWindowController<AskFrames>({
      label,
      create: () => create(life),
      emitOpen: (request) => deps.bridge.emitFrames(label, request),
      onReady: (cb) => deps.bridge.onOp((op) => op.op === "ready" && cb()),
      onError: failed,
    });
    ready = life;
    life.prepare();
  }

  function close(): void {
    holds = false;
    if (!ready || leaving !== undefined) return;
    if (!shown) {
      end();
      return;
    }
    // No frames play the page's exit over its last card.
    ready.open({ frames: [], name });
    leaving = setTimeout(end, EXIT_MS);
  }

  return {
    prepare,
    send(frames) {
      holds = frames.frames.length > 0;
      prepare();
      if (!ready) return;
      const back = leaving !== undefined;
      clearTimeout(leaving);
      leaving = undefined;
      name = frames.name;
      ready.open(frames);
      // A card back during the exit enters the page again.
      if (back) deps.bridge.emitEnter(label, side);
    },
    show() {
      if (!ready || awayHidden) return;
      later = false;
      queue(async () => {
        await (await windowOf(label))?.show();
        deps.bridge.emitEnter(label, side);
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
        const sw = screenWindow(win);
        const at = await deps.rect(px);
        // Read after the rect and before the size: a drag can start while the rect is computed.
        const position = await sw.frame();
        // A window the user dragged stays where they put it; a window on our spot follows her.
        const moved =
          placed !== null &&
          (Math.abs(position.x - placed.x) > 1 || Math.abs(position.y - placed.y) > 1);
        await sw.resize(at.width, at.height);
        if (!moved) {
          await sw.moveTo(at.x, at.y);
          // The OS may nudge the window, so the next resize compares against where it really went.
          const origin = await sw.frame();
          placed = { x: origin.x, y: origin.y };
        }
        side = at.side;
        // The first size after an open shows the cards: the page plays its entrance.
        if (!ready || later || shown || awayHidden) return;
        deps.bridge.emitEnter(label, side);
        notify(true);
      });
    },
    isOpen: () => ready !== null,
    side: () => side,
    async resolveSide() {
      side = (await deps.rect(1)).side;
      return side;
    },
    onShown(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    dispose() {
      offAway?.();
      end();
      listeners.clear();
    },
  };
}
