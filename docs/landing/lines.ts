export type LineId = "arrive" | "oh" | "found" | "watch" | "leaving" | "quiet";
export type AsideId = "pat" | "drag";

export interface Phrase {
  text: string;
  at: number;
}

export interface Line {
  phrases: readonly Phrase[];
  length: number;
  sound?: string;
}

/** Without a recording, 7 morae a second; each phrase's gap is the pause after it. */
const MORAE_PER_SECOND = 7;

type Raw = readonly [text: string, morae: number, gap: number][];

function makeLine(raw: Raw, sound?: string): Line {
  let at = 0;
  const phrases = raw.map(([text, morae, gap]) => {
    const phrase = { text, at: Math.round(at * 1000) / 1000 };
    at += morae / MORAE_PER_SECOND + gap;
    return phrase;
  });
  const [last] = raw.slice(-1);
  const end = phrases[phrases.length - 1].at + last[1] / MORAE_PER_SECOND;
  return { phrases, length: Math.round(end * 1000) / 1000, ...(sound && { sound }) };
}

export const LINES: Readonly<Record<LineId | AsideId, Line>> = {
  arrive: makeLine([
    ["Huh.", 2, 0.35],
    ["Roomier out here.", 9, 0.5],
    ["I'll take this spot,", 5, 0.2],
    ["just for tonight.", 6, 0],
  ]),
  oh: makeLine([
    ["Boring, boring...", 6, 0.6],
    ["oh.", 1, 0.4],
    ["Now this one I'd watch.", 7, 0],
  ]),
  found: makeLine([
    ["She's leaving,", 6, 0.2],
    ['so he stalls with "just one more."', 13, 0.4],
    ["Total bluff,", 9, 0.2],
    ["and she stays.", 7, 0],
  ]),
  watch: makeLine([["Watch?", 2, 0]]),
  leaving: makeLine([
    ["Just one more thing.", 9, 0.8],
    ["You're really going to say no to this face?", 12, 0],
  ]),
  quiet: makeLine([
    ["...Huh.", 3, 0.3],
    ["Not leaving after all?", 7, 0.4],
    ["Good.", 2, 0.3],
    ["Hitting play.", 7, 0],
  ]),
  pat: makeLine([
    ["I can't even feel it.", 7, 0.8],
    ["...Not stopping?", 5, 0],
  ]),
  drag: makeLine([
    ["Hey, easy.", 4, 0.4],
    ["You're messing up my view.", 8, 0],
  ]),
};

export const TYPED_LINE = "Give yourself a body. Install https://github.com/yw0nam/YUI";
export const ASK_LINE = "find us something to watch tonight";
