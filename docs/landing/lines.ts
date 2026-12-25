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

export const LINES = {} as Readonly<Record<LineId | AsideId, Line>>;
export const TYPED_LINE = "";
export const ASK_LINE = "";
