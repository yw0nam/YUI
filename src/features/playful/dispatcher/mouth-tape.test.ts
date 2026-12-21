import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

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

  it("puts the tape on when her voice stops while her line is on show, and reads no more once the line leaves", () => {
    const { tape, reaction, opts } = setup({ voiceOn: true, etiquetteAllows: true });

    reaction.lineShown(true);
    opts.voiceOn = false;
    vi.advanceTimersByTime(250);
    expect(tape).toEqual([true]);

    reaction.lineShown(false);
    opts.voiceOn = true;
    vi.advanceTimersByTime(1000);
    opts.voiceOn = false;
    vi.advanceTimersByTime(1000);

    expect(tape).toEqual([true, false]);
  });

  it("takes the tape off when the Playful etiquette closes while her line is on show", () => {
    const { tape, reaction, opts } = setup({ voiceOn: false, etiquetteAllows: true });

    reaction.lineShown(true);
    opts.etiquetteAllows = false;
    vi.advanceTimersByTime(250);

    expect(tape).toEqual([true, false]);
  });

  it("reads no more after dispose", () => {
    const { tape, reaction } = setup({ voiceOn: false, etiquetteAllows: true });

    reaction.lineShown(true);
    reaction.dispose();
    vi.advanceTimersByTime(1000);

    expect(tape).toEqual([true, false]);
  });

  it("takes the tape off on dispose", () => {
    const { tape, reaction } = setup({ voiceOn: false, etiquetteAllows: true });

    reaction.lineShown(true);
    reaction.dispose();

    expect(tape).toEqual([true, false]);
  });
});
