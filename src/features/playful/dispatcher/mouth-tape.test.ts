import { describe, expect, it } from "vitest";
import { createMouthTapeReaction } from "./mouth-tape";

function setup(opts: { voiceOn: boolean; etiquetteAllows: boolean }) {
  const tape: boolean[] = [];
  const reaction = createMouthTapeReaction({
    playfulGate: { etiquetteAllows: () => opts.etiquetteAllows },
    voiceOn: () => opts.voiceOn,
    setMouthTape: (on) => tape.push(on),
  });
  return { tape, reaction, opts };
}

describe("createMouthTapeReaction", () => {
  it("puts the tape on with her line and takes it off when the line leaves", () => {
    const { tape, reaction } = setup({ voiceOn: false, etiquetteAllows: true });

    reaction.lineShown(true);
    reaction.lineShown(false);

    expect(tape).toEqual([true, false]);
  });

  it.each([
    { name: "her voice can speak", voiceOn: true, etiquetteAllows: true },
    { name: "the Playful etiquette holds", voiceOn: false, etiquetteAllows: false },
  ])("leaves the tape off while $name", ({ voiceOn, etiquetteAllows }) => {
    const { tape, reaction } = setup({ voiceOn, etiquetteAllows });

    reaction.lineShown(true);
    reaction.lineShown(false);

    expect(tape).toEqual([]);
  });

  it("reads her voice when each line shows", () => {
    const { tape, reaction, opts } = setup({ voiceOn: true, etiquetteAllows: true });

    reaction.lineShown(true);
    reaction.lineShown(false);
    opts.voiceOn = false;
    reaction.lineShown(true);

    expect(tape).toEqual([true]);
  });

  it("takes the tape off on dispose", () => {
    const { tape, reaction } = setup({ voiceOn: false, etiquetteAllows: true });

    reaction.lineShown(true);
    reaction.dispose();

    expect(tape).toEqual([true, false]);
  });
});
