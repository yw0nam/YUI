/** The message window's input ops: a summon waits for OS focus, and a hand-over takes its draft back out. */

import type { InputDraft } from "../../io/bridge/message/message-bridge";
import type { DraftSurfaces } from "../../ui/surfaces/surfaces";

interface MessageInputPortOptions {
  surfaces: DraftSurfaces;
  /** Takes OS focus for this window so typing lands in its field. */
  focus(): Promise<void>;
  /** Answers a hand-over: its id and the draft, absent when the input held none. */
  emitDraft(id: number, draft: InputDraft | undefined): void;
  /** Opens this window's Things to do list. */
  openList(): void;
}

export function createMessageInputPort({
  surfaces,
  focus,
  emitDraft,
  openList,
}: MessageInputPortOptions) {
  // A summon waits for OS focus; a dismiss, hand-over or clear that arrives meanwhile cancels it.
  let summonToken = 0;
  let pendingSummon = false;
  /** The list opens with the input the pending summon opens. */
  let listAsked = false;
  const cancelSummon = (): void => {
    summonToken++;
    pendingSummon = false;
    listAsked = false;
  };
  return {
    summonInput(draft?: InputDraft) {
      const token = ++summonToken;
      pendingSummon = true;
      void focus().then(() => {
        if (token !== summonToken) return;
        pendingSummon = false;
        surfaces.summonInput(draft);
        if (listAsked) openList();
        listAsked = false;
      });
    },
    openThings() {
      if (pendingSummon) listAsked = true;
      else if (surfaces.isInputOpen()) openList();
    },
    dismissInput() {
      cancelSummon();
      surfaces.dismissInput();
    },
    handOverInput(id: number) {
      // A closed input keeps its draft in this window; only an open or opening one hands it back.
      if (!surfaces.isInputOpen() && !pendingSummon) return;
      cancelSummon();
      const draft = surfaces.takeDraft();
      surfaces.dismissInput();
      emitDraft(id, draft ?? undefined);
    },
    clearInput() {
      cancelSummon();
      surfaces.takeDraft();
      if (surfaces.isInputOpen()) surfaces.dismissInput();
    },
  };
}
