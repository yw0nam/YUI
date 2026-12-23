/** Holds the window-wide card drop cover open while the tab is mounted. */

import { type RefObject, useEffect } from "react";
import type { SubscribeFileDrop } from "../../../../../io/window/file-drop/file-drop";
import type { Logger } from "../../../../../logger";
import { createCardDrop } from "./card-drop";
import type { CardIo } from "./card-io";

interface CardDropDeps {
  /** The panel-wide element the cover fills, set once the panel renders. */
  host: RefObject<HTMLElement | null>;
  /** This window's file drag events; absent outside Tauri, and then no cover. */
  subscribe?: SubscribeFileDrop;
  io: Pick<CardIo, "isImporting" | "importDropped">;
  log: Logger;
}

export function useCardDrop({ host, subscribe, io, log }: CardDropDeps): void {
  useEffect(() => {
    if (!subscribe || !host.current) return;
    const cover = createCardDrop({
      root: host.current,
      subscribe,
      isImporting: io.isImporting,
      importDropped: io.importDropped,
      log,
    });
    return () => cover.dispose();
  }, [host, subscribe, io, log]);
}
