/**
 * fallback.test.ts — renderer idle-fallback seam.
 *
 * When a motion clip fails to load, the renderer must repair controller state by
 * force-committing idle (bypassing request() priority) and re-playing it, so a
 * failed motion never leaves `current`/`previousStable` pinned at the dead id and
 * never blocks a later lower-priority idle.
 *
 * createRenderer instantiates a real THREE.WebGLRenderer (no GL context in
 * node/jsdom), so the fallback decision is verified at its observable seam:
 * resolveFallback drives controller.resolve("idle") → force-commit, and
 * the renderer then calls startMotion on the returned motion. These tests model
 * exactly that wiring against the real motion-controller + real configs/motions.json.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { MotionRegistry } from "../../../contract";
import { resolveFallback } from "./fallback";
import { createMotionController } from "./motion-controller";

const realRegistry: MotionRegistry = JSON.parse(
  readFileSync(resolve(process.cwd(), "configs/motions.json"), "utf-8"),
);

describe("resolveFallback — failed clip repairs controller to idle", () => {
  // Fixture copy of a kind:state motion with no fallback — the generic recovery path.
  const noFallbackState: MotionRegistry = {
    ...realRegistry,
    thinking: {
      vrma_path: "/motions/thinking.vrma",
      kind: "state",
      loop: true,
      priority: 50,
      interrupt_policy: "ignore",
    },
  };

  it("a failed kind:state motion (thinking) is overwritten by force-committed idle", () => {
    const controller = createMotionController(noFallbackState, { rng: () => 0 });

    // Simulate playMotion having committed thinking *before* its async clip load failed:
    // current is now pinned at the dead state motion.
    const thinking = controller.resolve({ id: "thinking" });
    expect(thinking).not.toBeNull();
    controller.commit({ action: "play", motion: thinking! });
    expect(controller.current()?.id).toBe("thinking");

    // Clip load failed → fallback. Returns the idle motion to (re)play.
    const idle = resolveFallback(controller, "thinking");
    expect(idle).not.toBeNull();
    expect(idle!.id).toBe("idle");

    // Force-commit overwrote current with idle (ambient).
    expect(controller.current()?.id).toBe("idle");
  });

  it("force-committed idle repairs previousStable so a later oneshot returns to idle, not the dead motion", () => {
    const controller = createMotionController(realRegistry, { rng: () => 0 });

    const peek = controller.resolve({ id: "peek" })!;
    controller.commit({ action: "play", motion: peek });

    resolveFallback(controller, "peek");

    // Play a oneshot then finish it — it must return to idle (previousStable), not peek.
    const happy = controller.resolve({ id: "happy" })!;
    controller.commit({ action: "play", motion: happy });
    const next = controller.finish("happy");
    expect(next.action).toBe("play");
    expect(next.action === "play" && next.motion.id).toBe("idle");
  });

  it("idle's own load failure does NOT recurse (returns null)", () => {
    const controller = createMotionController(realRegistry, { rng: () => 0 });
    const idle = controller.resolve({ id: "idle" })!;
    controller.commit({ action: "play", motion: idle });

    expect(resolveFallback(controller, "idle")).toBeNull();
    // current is untouched — no force-commit, no recursion.
    expect(controller.current()?.id).toBe("idle");
  });

  it("returns null when idle is not registered (no force-commit possible)", () => {
    const noIdle: MotionRegistry = {
      drag: realRegistry.drag,
    };
    const controller = createMotionController(noIdle);
    expect(resolveFallback(controller, "drag")).toBeNull();
  });

  it("recursion guard tracks the controller's configured baseline, not a hardcoded 'idle'", () => {
    // baseline is 'window_sit' here; a failed 'window_sit' clip must NOT recurse,
    // while a failed 'idle' clip SHOULD fall back to the window_sit baseline.
    const controller = createMotionController(realRegistry, {
      rng: () => 0,
      baselineId: "window_sit",
    });

    expect(resolveFallback(controller, "window_sit")).toBeNull();

    const baseline = resolveFallback(controller, "idle");
    expect(baseline).not.toBeNull();
    expect(baseline!.id).toBe("window_sit");
  });

  it("forwards the failed motion's mirror to its configured fallback, never to the baseline", () => {
    const registry: MotionRegistry = {
      ...realRegistry,
      thinking: { ...realRegistry.thinking!, fallback: "thinking_free" },
      thinking_free: { ...realRegistry.thinking!, fallback: undefined },
    };
    const controller = createMotionController(registry, { rng: () => 0 });

    const configured = resolveFallback(controller, "thinking", "thinking_free", true);
    expect(configured!.id).toBe("thinking_free");
    expect(configured!.mirror).toBe(true);

    const baseline = resolveFallback(controller, "thinking", undefined, true);
    expect(baseline!.id).toBe("idle");
    expect(baseline!.mirror).toBe(false);
  });
});
