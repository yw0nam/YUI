/** A pet window's side of the Character menu: each open asked of the menu window while she is held, its picks run on her ports, its close letting her go. */

import type { HoldOptions } from "../../../ambient/locomotion/hold/holds";
import type { HitTestKnobs } from "../../../config/validators/avatar/types";
import type { ResistibleAction } from "../../../contract/types";
import type {
  CharacterMenu,
  MenuKind,
  MenuRows,
  MenuState,
} from "../../../io/bridge/settings-bridge";
import { createLogger } from "../../../logger";
import { MENU_OPEN_ATTR } from "../../../ui/surfaces/interactive-overlay";
import type { MenuActions } from "../ui/character-menu";
import type { MenuPlacementRead } from "./read-menu-placement";

const log = createLogger("pet-menu-opener");

/** How long the menu window gets to report shown, or closed after a close request. */
const REPLY_MS = 2000;

/** A second menu this window opens: its rows, what a pick runs, and where its column starts. */
export interface PetMenuRows {
  read(): MenuRows;
  pick(id: string): void | Promise<void>;
  /** Changes that redraw a shown menu without a click. */
  subscribe(cb: () => void): () => void;
  /** Where the column starts and grows from, in her window's px. */
  anchor(): Pick<MenuPlacementRead, "head" | "chest">;
  opened(): void;
  closed(): void;
}

export function createPetMenuOpener(deps: {
  /** This pet window's label. */
  label: string;
  kind: MenuKind;
  name: () => string;
  hitTest: () => HitTestKnobs;
  /** The pet window's UI layer, marked while her menu shows. */
  overlay: HTMLElement;
  locomotion: {
    hold(holder: string, on: boolean, opts?: HoldOptions): void;
    abortTravel(): Promise<void>;
  };
  readPlacement: () => Promise<MenuPlacementRead>;
  ports: { read(sessionId?: string): MenuState; actions: MenuActions };
  /** Rest's changes, which redraw a shown menu without a click. */
  subscribeRest(cb: () => void): () => void;
  /** Her body's, voice's and base pace's changes, which redraw a shown menu without a click. */
  subscribeChoices(cb: () => void): () => void;
  /** Her attitude's changes, which redraw a shown menu without a click. */
  subscribeAttitude(cb: () => void): () => void;
  /** Things to do's changes, which redraw a shown menu without a click. */
  subscribeThings(cb: () => void): () => void;
  /** Her letters' changes, which redraw a shown menu without a click. */
  subscribeLetters(cb: () => void): () => void;
  /** The Quit take's changes, which redraw a shown menu without a click. */
  subscribeHold?(cb: () => void): () => void;
  /** The menu `open("rows")` shows. */
  rows?: PetMenuRows;
  emit(message: CharacterMenu): void;
  focusWindow(): Promise<void>;
  /** The menu's first pick on a resisted action; the session names the open. */
  onResisted?: (sessionId: string, action: ResistibleAction) => void;
  /** The menu closes, so any running Quit take lets go. */
  onClosed?: () => void;
}): {
  /** Asks the menu window to open, unless an open of this window is pending or shown. */
  open(menu?: "character" | "rows"): Promise<void>;
  /** Takes the menu window's shown, action or closed report; other messages are ignored. */
  receive(message: CharacterMenu): void;
  /** Closes a pending or shown menu and lets her go. */
  dispose(): void;
} {
  const { overlay, locomotion, ports, emit } = deps;
  let seq = 0;
  /** The open asked for and not yet reported closed. */
  let current: string | null = null;
  /** Which menu the last open asked for. */
  let menu: "character" | "rows" = "character";
  let shown = false;
  /** How many states went out, so a pick whose store already sent one sends no second. */
  let statesSent = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onEnd: (() => void) | null = null;

  const ours = (id: string): boolean => id.startsWith(`${deps.label}#`);
  const read = (id: string): MenuState | MenuRows =>
    menu === "rows" && deps.rows ? deps.rows.read() : ports.read(id);
  const sendState = (): void => {
    if (!current || !shown) return;
    statesSent += 1;
    emit({ type: "state", id: current, state: read(current) });
  };
  const offRest = deps.subscribeRest(sendState);
  const offChoices = deps.subscribeChoices(sendState);
  const offAttitude = deps.subscribeAttitude(sendState);
  const offThings = deps.subscribeThings(sendState);
  const offLetters = deps.subscribeLetters(sendState);
  const offHold = deps.subscribeHold?.(sendState);
  const offRows = deps.rows?.subscribe(sendState);

  function end(): void {
    clearTimeout(timer);
    overlay.removeAttribute(MENU_OPEN_ATTR);
    locomotion.hold("menu", false);
    current = null;
    shown = false;
    deps.onClosed?.();
    if (menu === "rows") deps.rows?.closed();
    onEnd?.();
    onEnd = null;
  }

  /** Settles once the menu reports `id` closed, or after the reply time, when she is let go anyway. */
  function untilClosed(id: string): Promise<void> {
    return new Promise((resolve) => {
      const wait = setTimeout(() => {
        if (current === id) end();
        resolve();
      }, REPLY_MS);
      onEnd = () => {
        clearTimeout(wait);
        resolve();
      };
    });
  }

  async function open(asked: "character" | "rows" = "character"): Promise<void> {
    // The press that closes her menu never reopens it.
    if (current !== null) return;
    const id = `${deps.label}#${++seq}`;
    current = id;
    menu = asked;
    if (menu === "rows") deps.rows?.opened();
    let sent = false;
    locomotion.hold("menu", true, {
      onAbort: () => {
        if (current !== id) return;
        if (!sent) {
          end();
          return;
        }
        emit({ type: "close", id });
        return untilClosed(id);
      },
    });
    try {
      // A cancelled stroll or climb may still be unparking its travel.
      await locomotion.abortTravel();
    } catch (err) {
      log.warn("abort_travel_failed", { error: String(err) });
    }
    let placement: MenuPlacementRead;
    try {
      placement = await deps.readPlacement();
    } catch (err) {
      if (current === id) end();
      throw err;
    }
    if (current !== id) return;
    emit({
      type: "open",
      id,
      kind: deps.kind,
      name: deps.name(),
      state: read(id),
      ...placement,
      ...(menu === "rows" ? deps.rows?.anchor() : {}),
      hitTest: deps.hitTest(),
    });
    sent = true;
    timer = setTimeout(() => {
      if (current !== id || shown) return;
      end();
      log.warn("menu_open_timeout", { id });
    }, REPLY_MS);
  }

  async function run(message: Extract<CharacterMenu, { type: "action" }>): Promise<void> {
    const before = statesSent;
    try {
      if (message.action === "row") await deps.rows?.pick(message.value);
      // Each pick's value matches its action, as the bridge checked.
      else
        await (ports.actions[message.action] as (value: unknown) => void | Promise<void>)(
          message.value,
        );
    } catch (err) {
      log.warn("action_failed", { action: message.action, error: String(err) });
    }
    if (statesSent === before) sendState();
  }

  return {
    open,
    receive(message) {
      if (!ours(message.id)) return;
      if (message.type === "shown") {
        if (message.id !== current) {
          emit({ type: "close", id: message.id });
          return;
        }
        shown = true;
        clearTimeout(timer);
        overlay.setAttribute(MENU_OPEN_ATTR, "");
        // The open's state may be older than the window took to show.
        sendState();
      } else if (message.type === "action") void run(message);
      else if (message.type === "resisted") {
        if (message.id !== current) return;
        deps.onResisted?.(message.id, message.action);
        sendState();
      } else if (message.type === "closed" && message.id === current) {
        end();
        if (message.refocus)
          void deps.focusWindow().catch((err) => log.warn("focus_failed", { error: String(err) }));
      }
    },
    dispose() {
      offRest();
      offChoices();
      offAttitude();
      offThings();
      offLetters();
      offHold?.();
      offRows?.();
      if (!current) return;
      emit({ type: "close", id: current });
      end();
    },
  };
}
