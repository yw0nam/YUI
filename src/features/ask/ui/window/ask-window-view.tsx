/** The Ask window's view: its page rendered with React in one root, fed the frames its owner pet window sends. */

import type {
  AskWindowAnswer,
  AskWindowFrame,
} from "../../../../io/chat/tools/run/settings-request-frame";
import { mountReactRoot } from "../../../../ui/react-root/mount-react-root";
import type { LocalAccessAnswerPort } from "../local-access-request/local-access-request-card";
import { AskWindow } from "./ask-window";
import { watchAskFallbackHeight } from "./ask-window-height";
import { createAskWindowStore } from "./ask-window-store";

export interface AskWindowView {
  /** Shows these frames, oldest first, under her `name`; a frame's card keeps its DOM and draft while its kind and id stay. No frames plays the exit with the last card still drawn. */
  set(frames: AskWindowFrame[], name: string, focusKey?: string): void;
  /** Plays the entrance, grown from the side that faces her: she sits to the window's `side`'s opposite. */
  enter(side: "left" | "right"): void;
  onAnswer(cb: (answer: AskWindowAnswer) => boolean): void;
  /** 나중에, or Escape on a waiting card. */
  onLater(cb: () => void): void;
  /** A failed Plugin request's 닫기, or Escape on it, with its request_id. */
  onDismiss(cb: (id: string) => void): void;
  /** The height the window needs to show the page whole, from its first cards on. */
  onHeight(cb: (px: number) => void): void;
  /** The key of the page shown, on every set and page change. */
  onShownCard(cb: (key: string) => void): void;
  dispose(): void;
}

export function createAskWindowView(deps: {
  mount: HTMLElement;
  /** Her face, at the head's left. */
  face?: HTMLElement;
  /** Starts the OS window drag from a press on the head. */
  startDragging(): void;
  /** Sends a folder access answer directly to Rust. */
  answerLocalAccess: LocalAccessAnswerPort;
}): AskWindowView {
  const answerHandlers: Array<(answer: AskWindowAnswer) => boolean> = [];
  const laterHandlers: Array<() => void> = [];
  const dismissHandlers: Array<(id: string) => void> = [];
  const heightHandlers: Array<(px: number) => void> = [];
  const shownCardHandlers: Array<(key: string) => void> = [];
  const store = createAskWindowStore();
  function reportShownCard(): void {
    const state = store.current();
    if (state.leaving || state.shown === undefined) return;
    for (const cb of shownCardHandlers) cb(state.shown);
  }
  const viewStore = {
    ...store,
    go(step: number): boolean {
      const before = store.current().shown;
      const moved = store.go(step);
      if (moved && store.current().shown !== before) reportShownCard();
      return moved;
    },
  };
  const container = document.createElement("div");
  container.className = "yui-ask-root";
  deps.mount.append(container);
  function reportHeight(px: number): void {
    for (const cb of heightHandlers) cb(px);
  }
  const root = mountReactRoot(
    container,
    <AskWindow
      store={viewStore}
      mount={deps.mount}
      face={deps.face}
      onAnswer={(answer) => answerHandlers.map((cb) => cb(answer))[0] ?? false}
      onLocalAccessAnswer={deps.answerLocalAccess}
      onLater={() => {
        for (const cb of laterHandlers) cb();
      }}
      onDismiss={(id) => {
        for (const cb of dismissHandlers) cb(id);
      }}
      onHeight={reportHeight}
      startDragging={deps.startDragging}
    />,
    { name: "ask-window", title: "root_fallback.ask_title" },
  );
  const stopWatchingFallback = watchAskFallbackHeight(deps.mount, container, reportHeight);

  return {
    set(frames, name, focusKey) {
      store.set(frames, name, focusKey);
      reportShownCard();
    },
    enter: (side) =>
      store.enter(
        side,
        () => void container.querySelector<HTMLElement>(".yui-ask-window")?.offsetWidth,
      ),
    onAnswer: (cb) => void answerHandlers.push(cb),
    onLater: (cb) => void laterHandlers.push(cb),
    onDismiss: (cb) => void dismissHandlers.push(cb),
    onHeight: (cb) => void heightHandlers.push(cb),
    onShownCard: (cb) => void shownCardHandlers.push(cb),
    dispose() {
      stopWatchingFallback();
      root.unmount();
      container.remove();
    },
  };
}
