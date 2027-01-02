/** The Letters window's sheet facade: mounts the card view, tracks open/past reading and emits read, throw and close actions. */

import "../../../../ui/controls/card-window/card-window.css";
import "./letters-sheet.css";
import { createRef } from "react";
import type { Letter, LettersStore } from "../../../../settings/letters/letters-store";
import type { TooltipHostHandle } from "../../../../ui/controls/tooltip";
import { getLocale, subscribe as subscribeLocale } from "../../../../ui/i18n";
import { createDrawStore } from "../../../../ui/react-root/draw-store";
import { mountReactRoot } from "../../../../ui/react-root/mount-react-root";
import {
  type FocusTarget,
  type LettersSheetDraw,
  LettersSheetView,
  type SheetMode,
} from "./letters-sheet-view";

export interface LetterRef {
  id: string;
  written_at: number;
}

interface LettersSheetDeps {
  letters: Pick<LettersStore, "open" | "past" | "subscribe">;
  face?: HTMLElement;
  now(): number;
  startDragging(): void;
  actions: {
    read(ref: LetterRef): void;
    throwAway(ref: LetterRef): void;
    close(): void;
    openThings(): void;
  };
  onHeight(px: number): void;
}

export interface LettersSheet {
  enter(at: { side: "left" | "right"; name: string; resume?: boolean }): void;
  leave(): void;
  refresh(): void;
  dispose(): void;
}

interface ConfirmTarget {
  id: string;
  written_at: number;
  isPast: boolean;
}

/** Picks the newest unread open letter, else the newest open letter, else blank. */
function pickHome(open: readonly Letter[]): { mode: SheetMode; selectedId: string | null } {
  const first = open.find((l) => l.read_at === null) ?? open[0];
  return first ? { mode: "open", selectedId: first.id } : { mode: "blank", selectedId: null };
}

export function createLettersSheet(host: HTMLElement, deps: LettersSheetDeps): LettersSheet {
  const initialOpen = deps.letters.open();
  const initialPast = deps.letters.past();
  const home = pickHome(initialOpen);

  const store = createDrawStore<LettersSheetDraw>({
    open: initialOpen,
    past: initialPast,
    mode: home.mode,
    selectedId: home.selectedId,
    confirm: false,
    shown: false,
    side: "left",
    name: "",
    now: deps.now(),
    locale: getLocale(),
    swapKey: 0,
    focusIntent: null,
  });

  let disposed = false;
  let confirmTarget: ConfirmTarget | null = null;
  let prevOpenIds = initialOpen.map((l) => l.id);
  let focusSeq = 0;
  const sentReads = new Map<string, number>();

  const focus = (target: FocusTarget) => ({ target, seq: ++focusSeq });

  function emitReadIfShown(state: LettersSheetDraw): void {
    if (!state.shown || !state.selectedId) return;
    const shown = [...state.open, ...state.past].find((l) => l.id === state.selectedId);
    if (!shown || shown.read_at !== null) return;
    if (sentReads.get(shown.id) === shown.written_at) return;
    sentReads.set(shown.id, shown.written_at);
    deps.actions.read({ id: shown.id, written_at: shown.written_at });
  }

  function reconcile(
    state: LettersSheetDraw,
    open: Letter[],
    past: Letter[],
  ): Partial<LettersSheetDraw> {
    let { mode, selectedId, confirm, swapKey } = state;

    // A rewrite or close of the letter while its confirm is open folds the confirm.
    if (confirm && confirmTarget) {
      const target = confirmTarget;
      const pool = target.isPast ? past : open;
      const match = pool.find((l) => l.id === target.id);
      if (!match || match.written_at !== target.written_at) {
        confirm = false;
        confirmTarget = null;
      }
    }

    if (mode === "open") {
      if (!selectedId || !open.some((l) => l.id === selectedId)) {
        const oldIdx = selectedId ? prevOpenIds.indexOf(selectedId) : -1;
        const afterIds = oldIdx >= 0 ? new Set(prevOpenIds.slice(oldIdx + 1)) : new Set<string>();
        const next = open.find((l) => afterIds.has(l.id)) ?? open[open.length - 1];
        if (next) {
          selectedId = next.id;
        } else {
          mode = "blank";
          selectedId = null;
        }
        confirm = false;
        confirmTarget = null;
        swapKey += 1;
      }
    } else if (mode === "pastone") {
      if (!selectedId || !past.some((l) => l.id === selectedId)) {
        if (past.length > 0) {
          mode = "past";
          selectedId = null;
        } else {
          const picked = pickHome(open);
          mode = picked.mode;
          selectedId = picked.selectedId;
        }
        confirm = false;
        confirmTarget = null;
        swapKey += 1;
      }
    } else if (mode === "past" && past.length === 0) {
      const picked = pickHome(open);
      mode = picked.mode;
      selectedId = picked.selectedId;
      swapKey += 1;
    } else if (mode === "blank" && open.length > 0) {
      const picked = pickHome(open);
      mode = picked.mode;
      selectedId = picked.selectedId;
      swapKey += 1;
    }

    return { open, past, mode, selectedId, confirm, swapKey, now: deps.now() };
  }

  function syncFromStore(): void {
    if (disposed) return;
    const open = deps.letters.open();
    const past = deps.letters.past();
    const next = reconcile(store.get(), open, past);
    prevOpenIds = open.map((l) => l.id);
    store.set(next);
    emitReadIfShown(store.get());
  }

  function currentShownLetter(): { letter: Letter; isPast: boolean } | null {
    const state = store.get();
    if (state.mode === "open" && state.selectedId) {
      const letter = state.open.find((l) => l.id === state.selectedId);
      return letter ? { letter, isPast: false } : null;
    }
    if (state.mode === "pastone" && state.selectedId) {
      const letter = state.past.find((l) => l.id === state.selectedId);
      return letter ? { letter, isPast: true } : null;
    }
    return null;
  }

  function handleKeyDown(event: KeyboardEvent): void {
    if (disposed || event.key !== "Escape") return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (!store.get().shown) return;
    event.preventDefault();
    deps.actions.close();
  }

  const tooltip = createRef<TooltipHostHandle>();
  const container = document.createElement("div");
  container.className = "yui-letters-root";
  host.append(container);

  const root = mountReactRoot(
    container,
    <LettersSheetView
      store={store}
      tooltip={tooltip}
      face={deps.face}
      actions={{
        onPage(delta) {
          const state = store.get();
          if (state.mode !== "open" || !state.selectedId) return;
          const idx = state.open.findIndex((l) => l.id === state.selectedId);
          const target = state.open[idx + delta];
          if (!target) return;
          confirmTarget = null;
          store.set({
            selectedId: target.id,
            confirm: false,
            swapKey: state.swapKey + 1,
          });
          emitReadIfShown(store.get());
        },
        onShowPast() {
          const state = store.get();
          confirmTarget = null;
          store.set({
            mode: "past",
            selectedId: null,
            confirm: false,
            swapKey: state.swapKey + 1,
            focusIntent: focus("body"),
          });
        },
        onBackFromPast() {
          const state = store.get();
          confirmTarget = null;
          const picked = pickHome(state.open);
          store.set({
            mode: picked.mode,
            selectedId: picked.selectedId,
            confirm: false,
            swapKey: state.swapKey + 1,
            focusIntent: focus("body"),
          });
          emitReadIfShown(store.get());
        },
        onSelectPast(id) {
          const state = store.get();
          confirmTarget = null;
          store.set({
            mode: "pastone",
            selectedId: id,
            confirm: false,
            swapKey: state.swapKey + 1,
            focusIntent: focus("body"),
          });
          emitReadIfShown(store.get());
        },
        onAskThrow() {
          const current = currentShownLetter();
          if (!current) return;
          confirmTarget = {
            id: current.letter.id,
            written_at: current.letter.written_at,
            isPast: current.isPast,
          };
          store.set({ confirm: true, focusIntent: focus("cancel") });
        },
        onCancelThrow() {
          confirmTarget = null;
          store.set({ confirm: false, focusIntent: focus("toss") });
        },
        onConfirmThrow() {
          const target = confirmTarget;
          confirmTarget = null;
          store.set({ confirm: false, focusIntent: focus("body") });
          if (!target) return;
          deps.actions.throwAway({ id: target.id, written_at: target.written_at });
        },
        onClose: () => deps.actions.close(),
        onOpenThings: () => deps.actions.openThings(),
        onHeight: (px) => deps.onHeight(px),
        startDragging: deps.startDragging,
      }}
    />,
    { name: "letters-sheet" },
  );

  const doc = host.ownerDocument;
  doc.addEventListener("keydown", handleKeyDown);
  const offLetters = deps.letters.subscribe(syncFromStore);
  const offLocale = subscribeLocale((locale) => {
    if (!disposed) store.set({ locale });
  });

  return {
    enter({ side, name, resume }) {
      if (disposed) return;
      const open = deps.letters.open();
      const past = deps.letters.past();
      const state = store.get();
      prevOpenIds = open.map((l) => l.id);

      if (resume) {
        const reconciled = reconcile(state, open, past);
        store.set({ ...reconciled, shown: true, side, name });
      } else {
        confirmTarget = null;
        const picked = pickHome(open);
        const changed = picked.mode !== state.mode || picked.selectedId !== state.selectedId;
        store.set({
          open,
          past,
          mode: picked.mode,
          selectedId: picked.selectedId,
          confirm: false,
          shown: true,
          side,
          name,
          now: deps.now(),
          swapKey: state.shown && changed ? state.swapKey + 1 : state.swapKey,
        });
      }
      emitReadIfShown(store.get());
    },
    leave() {
      if (disposed) return;
      tooltip.current?.close();
      confirmTarget = null;
      sentReads.clear();
      store.set({ shown: false, confirm: false });
    },
    refresh() {
      syncFromStore();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      doc.removeEventListener("keydown", handleKeyDown);
      offLetters();
      offLocale();
      root.unmount();
      container.remove();
    },
  };
}
