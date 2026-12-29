/** Wires the Character menu into the pet window: a right-click on her opens it in the Character menu window, which sends her picks back here. */

import type { HitTestKnobs } from "../../../config/validators/avatar/types";
import type { ResistibleAction } from "../../../contract/types";
import type { MenuKind, MenuState, SettingsBridge } from "../../../io/bridge/settings-bridge";
import { focusCurrentWindow } from "../../../io/window/current-window";
import type { ScreenMonitor, ScreenWindow } from "../../../io/window/geometry/screen-geometry";
import { createLogger } from "../../../logger";
import type { Renderer } from "../../../renderer";
import type { MenuActions } from "../ui/character-menu";
import { createPetMenuOpener, type PetMenuRows } from "./pet-menu-opener";
import { readMenuPlacement } from "./read-menu-placement";

const log = createLogger("wire-character-menu");

export function wireCharacterMenu(deps: {
  stage: HTMLElement;
  /** The pet window's UI layer, marked while her menu shows. */
  overlay: HTMLElement;
  /** This pet window's label. */
  label: string;
  kind: MenuKind;
  name: () => string;
  renderer: Pick<Renderer, "getTapPoints" | "getSilhouetteBounds">;
  locomotion: Parameters<typeof createPetMenuOpener>[0]["locomotion"] & {
    frame: {
      frameWindow(): Pick<ScreenWindow, "frame">;
      listMonitors(): Promise<ScreenMonitor[]>;
    };
  };
  hitTest: () => HitTestKnobs;
  bridge: Pick<SettingsBridge, "emitCharacterMenu" | "onCharacterMenu">;
  ports: { read(): MenuState; actions: MenuActions };
  subscribeRest(cb: () => void): () => void;
  /** Her body's, voice's and base pace's changes. */
  subscribeChoices(cb: () => void): () => void;
  subscribeAttitude(cb: () => void): () => void;
  /** Things to do's changes, which redraw a shown menu without a click. */
  subscribeThings(cb: () => void): () => void;
  /** Her letters' changes, which redraw a shown menu without a click. */
  subscribeLetters(cb: () => void): () => void;
  /** The Quit take's changes, which redraw a shown menu without a click. */
  subscribeHold?(cb: () => void): () => void;
  /** Whether the Character menu window exists: without Tauri a right-click opens nothing. */
  isTauri: () => boolean;
  /** The menu's first pick on a resisted action; the session names the open. */
  onResisted?: (sessionId: string, action: ResistibleAction) => void;
  /** The menu closes, so any running Quit take lets go. */
  onClosed?: () => void;
  /** The menu `openRows` shows. */
  rows?: PetMenuRows;
}): {
  /** Opens the menu of rows beside her. */
  openRows(): void;
  dispose(): void;
} {
  const opener = createPetMenuOpener({
    label: deps.label,
    kind: deps.kind,
    name: deps.name,
    hitTest: deps.hitTest,
    overlay: deps.overlay,
    locomotion: deps.locomotion,
    readPlacement: () =>
      readMenuPlacement({ renderer: deps.renderer, locomotion: deps.locomotion }),
    ports: deps.ports,
    subscribeRest: deps.subscribeRest,
    subscribeChoices: deps.subscribeChoices,
    subscribeAttitude: deps.subscribeAttitude,
    subscribeThings: deps.subscribeThings,
    subscribeLetters: deps.subscribeLetters,
    subscribeHold: deps.subscribeHold,
    emit: deps.bridge.emitCharacterMenu,
    focusWindow: focusCurrentWindow,
    onResisted: deps.onResisted,
    onClosed: deps.onClosed,
    rows: deps.rows,
  });
  function open(menu: "character" | "rows"): void {
    if (!deps.isTauri()) return;
    opener.open(menu).catch((err) => log.warn("open_failed", { error: String(err) }));
  }
  function onContextMenu(e: MouseEvent): void {
    e.preventDefault();
    open("character");
  }
  const offMenu = deps.bridge.onCharacterMenu(opener.receive);
  deps.stage.addEventListener("contextmenu", onContextMenu);
  return {
    openRows: () => open("rows"),
    dispose() {
      deps.stage.removeEventListener("contextmenu", onContextMenu);
      offMenu();
      opener.dispose();
    },
  };
}
