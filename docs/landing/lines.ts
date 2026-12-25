import arriveUrl from "./voice/arrive.mp3?url";
import dragUrl from "./voice/drag.mp3?url";
import foundUrl from "./voice/found.mp3?url";
import leavingUrl from "./voice/leaving.mp3?url";
import ohUrl from "./voice/oh.mp3?url";
import patUrl from "./voice/pat.mp3?url";
import quietUrl from "./voice/quiet.mp3?url";
import rawTimes from "./voice/times.json";
import watchUrl from "./voice/watch.mp3?url";

export type LineId = "arrive" | "oh" | "found" | "watch" | "leaving" | "quiet";
export type AsideId = "pat" | "drag";

export interface Phrase {
  text: string;
  at: number;
}

export interface Line {
  phrases: readonly Phrase[];
  length: number;
  sound: string;
}

interface Timings {
  at: readonly number[];
  length: number;
}

const TIMINGS = rawTimes as Record<LineId | AsideId, Timings>;

const TEXTS: Record<LineId | AsideId, readonly string[]> = {
  arrive: ["Huh.", "Roomier out here.", "I'll take this spot,", "just for tonight."],
  oh: ["Boring, boring...", "oh.", "Now this one I'd watch."],
  found: ["She's leaving,", 'so he stalls with "just one more."', "Total bluff,", "and she stays."],
  watch: ["Watch?"],
  leaving: ["Just one more thing.", "You're really going to say no to this face?"],
  quiet: ["...Huh.", "Not leaving after all?", "Good.", "Hitting play."],
  pat: ["I can't even feel it.", "...Not stopping?"],
  drag: ["Hey, easy.", "You're messing up my view."],
};

const SOUNDS: Record<LineId | AsideId, string> = {
  arrive: arriveUrl,
  oh: ohUrl,
  found: foundUrl,
  watch: watchUrl,
  leaving: leavingUrl,
  quiet: quietUrl,
  pat: patUrl,
  drag: dragUrl,
};

function line(id: LineId | AsideId): Line {
  const timing = TIMINGS[id];
  return {
    phrases: TEXTS[id].map((text, i) => ({ text, at: timing.at[i] })),
    length: timing.length,
    sound: SOUNDS[id],
  };
}

export const LINES: Readonly<Record<LineId | AsideId, Line>> = {
  arrive: line("arrive"),
  oh: line("oh"),
  found: line("found"),
  watch: line("watch"),
  leaving: line("leaving"),
  quiet: line("quiet"),
  pat: line("pat"),
  drag: line("drag"),
};

export const TYPED_LINE = "Give yourself a body. Install https://github.com/yw0nam/YUI";
export const ASK_LINE = "find us something to watch tonight";
