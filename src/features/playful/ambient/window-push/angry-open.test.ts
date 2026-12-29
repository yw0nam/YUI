import { expect, it, vi } from "vitest";
import { createAngryOpen } from "./angry-open";

function setup(
  opts: {
    canStartMotion?: boolean;
    isConversationFree?: boolean;
    canClaimBody?: boolean;
    canKickWindow?: boolean;
    reducedMotion?: boolean;
    kickStarts?: boolean;
  } = {},
) {
  const gate = {
    canKickWindow: vi.fn(() => opts.canKickWindow ?? true),
    markWindowKick: vi.fn(),
  };
  const availability = {
    isConversationFree: vi.fn(() => opts.isConversationFree ?? true),
    canClaimBody: vi.fn(() => opts.canClaimBody ?? true),
    canStartMotion: vi.fn(() => opts.canStartMotion ?? true),
  };
  const kick = vi.fn(async () => opts.kickStarts ?? true);
  const playMotion = vi.fn();
  const angryOpen = createAngryOpen({
    gate,
    availability,
    kick,
    renderer: { playMotion },
    reducedMotion: () => opts.reducedMotion ?? false,
  });
  return { gate, availability, kick, playMotion, angryOpen };
}

it("marks the cooldown and plays no sulk when the kick starts", async () => {
  const { gate, kick, playMotion, angryOpen } = setup();

  await angryOpen();

  expect(kick).toHaveBeenCalledOnce();
  expect(gate.markWindowKick).toHaveBeenCalledOnce();
  expect(gate.markWindowKick.mock.invocationCallOrder[0]).toBeGreaterThan(
    kick.mock.invocationCallOrder[0]!,
  );
  expect(playMotion).not.toHaveBeenCalled();
});

it("plays one sulk and leaves the cooldown alone when the kick did not start", async () => {
  const { gate, kick, playMotion, angryOpen } = setup();
  kick.mockResolvedValue(false);

  await angryOpen();

  expect(kick).toHaveBeenCalledOnce();
  expect(gate.markWindowKick).not.toHaveBeenCalled();
  expect(playMotion).toHaveBeenCalledExactlyOnceWith({ id: "sulk" });
});

it.each([
  ["canStartMotion", { canStartMotion: false, kickStarts: false }],
  ["isConversationFree", { isConversationFree: false, kickStarts: false }],
  ["reducedMotion", { reducedMotion: true, kickStarts: false }],
] as const)("holds the sulk back when %s says no", async (_reason, block) => {
  const { gate, playMotion, angryOpen } = setup(block);

  await angryOpen();

  expect(gate.markWindowKick).not.toHaveBeenCalled();
  expect(playMotion).not.toHaveBeenCalled();
});
