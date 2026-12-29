import { expect, it, vi } from "vitest";
import { createAngryOpen } from "./angry-open";

function setup() {
  const gate = {
    canKickWindow: vi.fn(() => true),
    markWindowKick: vi.fn(),
  };
  const availability = {
    isConversationFree: vi.fn(() => true),
    canClaimBody: vi.fn(() => true),
    canStartMotion: vi.fn(() => true),
  };
  const kick = vi.fn(async () => true);
  const playMotion = vi.fn();
  const angryOpen = createAngryOpen({
    gate,
    availability,
    kick,
    renderer: { playMotion },
    reducedMotion: () => false,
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
