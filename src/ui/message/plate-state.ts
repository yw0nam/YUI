/** The name plate's turn state: responding from a line's begin to its end or hide, waiting while a card shows, thinking while busy. */

import type { UtteranceIdentity } from "../../contract";
import type { AskWindowFrame } from "../../io/chat/tools/run/settings-request-frame";
import type { MessagePlate } from "./message-plate";

type Driven = {
  beginSpeech(identity?: UtteranceIdentity, opts?: { aside?: boolean }): void;
  endSpeech(opts?: { defer?: boolean }, identity?: UtteranceIdentity): void;
  hideSpeech(): void;
  setAsks(frames: AskWindowFrame[]): void;
  setBusy(busy: boolean): void;
};

/** The same surfaces, with the plate following their speech, ask and busy state. */
export function withPlateState<S extends Driven>(
  plate: Pick<MessagePlate, "setLive" | "setBusy" | "setWaiting">,
  surfaces: S,
): S {
  return {
    ...surfaces,
    beginSpeech(...args: Parameters<Driven["beginSpeech"]>) {
      plate.setLive(true);
      surfaces.beginSpeech(...args);
    },
    endSpeech(...args: Parameters<Driven["endSpeech"]>) {
      plate.setLive(false);
      surfaces.endSpeech(...args);
    },
    hideSpeech() {
      plate.setLive(false);
      surfaces.hideSpeech();
    },
    setAsks(frames: Parameters<Driven["setAsks"]>[0]) {
      plate.setWaiting(frames.length > 0);
      surfaces.setAsks(frames);
    },
    setBusy(busy: boolean) {
      plate.setBusy(busy);
      surfaces.setBusy(busy);
    },
  };
}
