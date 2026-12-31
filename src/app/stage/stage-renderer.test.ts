import { describe, expect, it, vi } from "vitest";
import type { Renderer } from "../../renderer";
import { createCameraSettings } from "../../settings/avatar/camera-settings";
import { createFlagSettings } from "../../settings/persisted-store";
import { createStageRenderer } from "./stage-renderer";

describe("createStageRenderer", () => {
  it("stops the real Tier 1 ambient before disposing the renderer", () => {
    const events: string[] = [];
    const setZoom = vi.fn();
    const setOrbit = vi.fn();
    const setIdleThrottleEnabled = vi.fn();
    const renderer = {
      setZoom,
      setOrbit,
      setIdleThrottleEnabled,
      onTick: () => {
        events.push("hook:onTick");
        return () => events.push("unhook:onTick");
      },
      onBoneOffsets: () => {
        events.push("hook:onBoneOffsets");
        return () => events.push("unhook:onBoneOffsets");
      },
      onGazeShift: () => {
        events.push("hook:onGazeShift");
        return () => events.push("unhook:onGazeShift");
      },
      onAttentionNod: () => {
        events.push("hook:onAttentionNod");
        return () => events.push("unhook:onAttentionNod");
      },
      setGazeSaccades: (on: boolean) => events.push(`gaze:${on}`),
      setAmbientBlink: (weight: number) => events.push(`blink:${weight}`),
      dispose: () => events.push("renderer.dispose"),
    } as unknown as Renderer;
    const stage = {
      addEventListener: (type: string) => events.push(`stage:${type}:on`),
      removeEventListener: (type: string) => events.push(`stage:${type}:off`),
    } as unknown as HTMLElement;
    const disposers: Array<() => void> = [];

    const result = createStageRenderer({
      stage,
      settings: {
        cameraSettings: createCameraSettings(),
        idleThrottleSettings: createFlagSettings(true),
      },
      register: (dispose) => disposers.push(dispose),
      createRenderer: () => renderer,
    });

    expect(result.renderer).toBe(renderer);
    expect(setZoom).toHaveBeenCalledWith(1);
    expect(setOrbit).toHaveBeenCalledWith({ azimuth: 0, polar: Math.PI / 2 });
    expect(setIdleThrottleEnabled).toHaveBeenCalledWith(true);
    expect(events).toEqual([
      "stage:wheel:on",
      "gaze:true",
      "hook:onTick",
      "hook:onBoneOffsets",
      "hook:onGazeShift",
      "hook:onAttentionNod",
    ]);

    for (const dispose of disposers.reverse()) dispose();

    expect(events).toEqual([
      "stage:wheel:on",
      "gaze:true",
      "hook:onTick",
      "hook:onBoneOffsets",
      "hook:onGazeShift",
      "hook:onAttentionNod",
      "gaze:false",
      "unhook:onTick",
      "unhook:onBoneOffsets",
      "unhook:onGazeShift",
      "unhook:onAttentionNod",
      "blink:0",
      "renderer.dispose",
      "stage:wheel:off",
    ]);
  });
});
