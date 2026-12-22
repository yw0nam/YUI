import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMouthTapeReaction } from "./mouth-tape";

function setup(opts: { voiceOn: boolean; etiquetteAllows: boolean; enabled?: boolean }) {
  const tape: boolean[] = [];
  const state = { enabled: true, ...opts };
  const reaction = createMouthTapeReaction({
    playfulGate: { etiquetteAllows: () => state.etiquetteAllows },
    voiceOn: () => state.voiceOn,
    enabled: () => state.enabled,
    setMouthTape: (on) => tape.push(on),
  });
  return { tape, reaction, opts: state };
}

describe("createMouthTapeReaction", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("puts the tape on at construction when her voice is off and the Playful etiquette allows", () => {
    const { tape, reaction } = setup({ voiceOn: false, etiquetteAllows: true });

    expect(tape).toEqual([true]);
    reaction.dispose();
  });

  it("leaves the tape off while her voice can speak", () => {
    const { tape, reaction } = setup({ voiceOn: true, etiquetteAllows: true });

    expect(tape).toEqual([]);
    reaction.dispose();
  });

  it("puts the tape on when her voice goes off later", () => {
    const { tape, reaction, opts } = setup({ voiceOn: true, etiquetteAllows: true });

    opts.voiceOn = false;
    vi.advanceTimersByTime(250);

    expect(tape).toEqual([true]);
    reaction.dispose();
  });

  it("takes the tape off when the Playful etiquette closes", () => {
    const { tape, reaction, opts } = setup({ voiceOn: false, etiquetteAllows: true });

    opts.etiquetteAllows = false;
    vi.advanceTimersByTime(250);

    expect(tape).toEqual([true, false]);
    reaction.dispose();
  });

  it("takes the tape off on dispose and reads no more", () => {
    const { tape, reaction } = setup({ voiceOn: false, etiquetteAllows: true });

    reaction.dispose();
    vi.advanceTimersByTime(1000);

    expect(tape).toEqual([true, false]);
  });

  it("leaves the tape off while the switch is off", () => {
    const { tape, reaction } = setup({
      voiceOn: false,
      etiquetteAllows: true,
      enabled: false,
    });

    expect(tape).toEqual([]);
    reaction.dispose();
  });

  it("takes the tape off when the switch turns off while the tape is on", () => {
    const { tape, reaction, opts } = setup({ voiceOn: false, etiquetteAllows: true });

    opts.enabled = false;
    vi.advanceTimersByTime(250);

    expect(tape).toEqual([true, false]);
    reaction.dispose();
  });
});
