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
  arrive: [
    "Huh, so this is outside...",
    "looks pretty cozy.",
    "From today,",
    "I'm calling this home.",
  ],
  oh: ["Hmm, not really feeling any of these...", "oh, hold on,", "doesn't this one look good?"],
  found: [
    "She's heading out,",
    'so he pulls a "just one more" bluff.',
    "It's so obvious,",
    "yet she stays.",
  ],
  watch: ["Come on, watch it with me?"],
  leaving: [
    "Wait, don't go yet, just one more thing.",
    "You're really leaving when I ask like this?",
  ],
  quiet: ["Hehe,", "staying after all, huh?", "Alright then,", "I'm hitting play."],
  pat: ["I can't feel that through the screen...", "go ahead till you're happy, though."],
  drag: ["Whoa, don't just drag it like that,", "I'm still sitting up here."],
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
