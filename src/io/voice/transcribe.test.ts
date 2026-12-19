import { describe, expect, it } from "vitest";
import { downsampleTo16k } from "./transcribe";

describe("downsampleTo16k", () => {
  it("resamples 48 kHz audio to 16 kHz at every third sample", () => {
    const input = new Float32Array(4800);
    for (let i = 0; i < input.length; i++) input[i] = i;

    const out = downsampleTo16k(input, 48000);

    expect(out.length).toBe(1600);
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(3);
    expect(out[1599]).toBe(4797);
  });

  it("resamples 44.1 kHz audio to 16 kHz, keeping a constant level", () => {
    const out = downsampleTo16k(new Float32Array(4410).fill(0.25), 44100);

    expect(out.length).toBe(1600);
    expect(out[0]).toBe(0.25);
    expect(out[1599]).toBe(0.25);
  });

  it("passes 16 kHz audio through unchanged", () => {
    const out = downsampleTo16k(new Float32Array([0.5, -0.25, 0.125]), 16000);

    expect(Array.from(out)).toEqual([0.5, -0.25, 0.125]);
  });
});
