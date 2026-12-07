/**
 * Sends a settings window's stage spot, where her window docks, to its pet window: at boot, on a
 * move, on the stage's layout at a new size, on a visibility change when it changed, and on every
 * ask; null while minimised.
 */

import { createLogger } from "../../../logger";
import { isTauri } from "../../../tauri-env";
import type { SettingsStage, StageSpot } from "../../bridge/settings-bridge";
import { latestOnly } from "../latest-only";
import { screenWindow } from "./tauri-frame-window";

const log = createLogger("stage-spot");

export function sendStageSpot(deps: {
  emit(stage: SettingsStage): void;
  onAsk(cb: () => void): () => void;
  /** The window's bound preset; null for main's settings window. */
  preset: string | null;
  /** The stage column; its top padding is the spot's height. */
  stage: HTMLElement;
}): () => void {
  if (!isTauri()) return () => {};
  const { preset, stage } = deps;
  const current = import("@tauri-apps/api/window").then((m) => m.getCurrentWindow());
  let disposed = false;
  const unlisteners: Array<() => void> = [];
  let asked = false;
  // A visibility change voids a read already in flight.
  let epoch = 0;
  let last = "";

  async function read(): Promise<StageSpot | null> {
    const win = await current;
    const sw = screenWindow();
    const [content, scale, minimized] = await Promise.all([
      sw.contentFrame(),
      sw.backingScale(),
      win.isMinimized(),
    ]);
    if (minimized) return null;
    const box = stage.getBoundingClientRect();
    // macOS counts the title bar inside the content area; the page starts below it.
    const titleBar = content.height - window.innerHeight;
    return {
      x: content.x + box.left,
      y: content.y + titleBar + box.top,
      width: box.width,
      height: Number.parseFloat(getComputedStyle(stage).paddingTop),
      scale,
    };
  }

  const send = latestOnly(async () => {
    const seen = epoch;
    const spot = await read();
    if (disposed || seen !== epoch) return;
    const sent = JSON.stringify(spot);
    if (sent === last && !asked) return;
    last = sent;
    asked = false;
    deps.emit({ preset, spot });
  });
  const trySend = (): void =>
    void send().catch((err) => log.warn("stage_spot_read_failed", { error: String(err) }));

  const onVisibility = (): void => {
    epoch += 1;
    trySend();
  };
  document.addEventListener("visibilitychange", onVisibility);
  // After layout, so a window resize never sends the stage's size from before it.
  const laidOut = new ResizeObserver(trySend);
  laidOut.observe(stage);
  unlisteners.push(
    () => document.removeEventListener("visibilitychange", onVisibility),
    () => laidOut.disconnect(),
    deps.onAsk(() => {
      asked = true;
      trySend();
    }),
  );
  void (async () => {
    const win = await current;
    const off = await win.onMoved(trySend);
    if (disposed) off();
    else unlisteners.push(off);
  })().catch((err) => log.warn("stage_spot_listen_failed", { error: String(err) }));
  trySend();

  return () => {
    disposed = true;
    for (const off of unlisteners.splice(0)) off();
  };
}
