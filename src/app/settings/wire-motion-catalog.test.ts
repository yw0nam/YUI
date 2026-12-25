import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig, ConfigSection } from "../../config/load";
import type { Closeness, MotionRegistry } from "../../contract";
import type { MotionPreview } from "../../io/bridge/settings-bridge";
import type { Renderer } from "../../renderer";
import { createMotionSettings } from "../../settings/avatar/motions/motion-settings";
import { createUserMotions } from "../../settings/avatar/motions/user-motions";
import { wireMotionCatalog } from "./wire-motion-catalog";

const BUILT_IN: MotionRegistry = {
  idle: {
    vrma_path: "/motions/calm.vrma",
    variants: ["/motions/calm.vrma", "/motions/idle_01.vrma"],
    closeness_variants: {
      closer: ["/motions/calm.vrma", "/motions/idle_14.vrma"],
      distant: ["/motions/calm.vrma"],
    },
    kind: "ambient",
    loop: true,
    priority: 10,
    interrupt_policy: "ignore",
  },
  happy: {
    vrma_path: "/motions/happy.vrma",
    kind: "oneshot",
    loop: false,
    priority: 70,
    interrupt_policy: "replace",
  },
};

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

type ClipInput = { clipId: string; file: string; fileName: string };

async function build(
  opts: {
    motions?: MotionRegistry;
    clips?: ClipInput[];
    configure?: (settings: ReturnType<typeof createMotionSettings>) => void;
    away?: boolean;
  } = {},
) {
  const motions = opts.motions ?? BUILT_IN;
  const calls: string[] = [];
  const setMotionRegistry = vi.fn<(registry: MotionRegistry) => void>(() => {
    calls.push("setMotionRegistry");
  });
  const setIdleVariants = vi.fn<(paths: readonly string[]) => void>(() => {
    calls.push("setIdleVariants");
  });
  const playMotion = vi.fn<Renderer["playMotion"]>(() => null);
  const userMotions = createUserMotions();
  if (opts.clips) userMotions.add(opts.clips, Object.keys(motions));
  const motionSettings = createMotionSettings();
  opts.configure?.(motionSettings);

  let cfg = { motions, emotionRegistry: { neutral: {} } } as unknown as AppConfig;
  const configListeners = new Set<(cfg: AppConfig, changed: ReadonlySet<ConfigSection>) => void>();
  const config = {
    get: () => cfg,
    subscribe: (cb: (cfg: AppConfig, changed: ReadonlySet<ConfigSection>) => void) => {
      configListeners.add(cb);
      return () => configListeners.delete(cb);
    },
  };

  let closeness: Closeness = "neutral";
  const closenessListeners = new Set<() => void>();
  const getCloseness = () => closeness;
  const subscribeCloseness = (cb: () => void) => {
    closenessListeners.add(cb);
    return () => closenessListeners.delete(cb);
  };

  let away = opts.away ?? false;
  const previewListeners = new Set<(preview: MotionPreview) => void>();
  const onMotionPreview = vi.fn((cb: (preview: MotionPreview) => void) => {
    previewListeners.add(cb);
    return () => previewListeners.delete(cb);
  });

  const teardowns: Array<() => void> = [];
  const wiring = await wireMotionCatalog({
    config,
    userMotions,
    motionSettings,
    getCloseness,
    subscribeCloseness,
    resolveClipUrl: (file) => file,
    renderer: { setIdleVariants, setMotionRegistry, playMotion },
    onMotionPreview,
    isAway: () => away,
    register: (dispose) => {
      teardowns.push(dispose);
    },
  });

  return {
    wiring,
    calls,
    setMotionRegistry,
    setIdleVariants,
    playMotion,
    onMotionPreview,
    userMotions,
    motionSettings,
    changeMotions(motions: MotionRegistry) {
      cfg = { ...cfg, motions };
      for (const cb of configListeners) cb(cfg, new Set<ConfigSection>(["motions"]));
    },
    changeOther() {
      cfg = { ...cfg, emotionRegistry: { neutral: {}, happy: {} } } as unknown as AppConfig;
      for (const cb of configListeners) cb(cfg, new Set<ConfigSection>(["emotionRegistry"]));
    },
    setCloseness(next: Closeness) {
      closeness = next;
      for (const cb of closenessListeners) cb();
    },
    setAway(next: boolean) {
      away = next;
    },
    preview(preview: MotionPreview) {
      for (const cb of previewListeners) cb(preview);
    },
    dispose() {
      for (const teardown of teardowns.splice(0)) teardown();
    },
  };
}

describe("wireMotionCatalog", () => {
  it("sets the registry and idle list synchronously before returning", () => {
    const setMotionRegistry = vi.fn();
    const setIdleVariants = vi.fn();
    const wiring = wireMotionCatalog({
      config: {
        get: () => ({ motions: BUILT_IN }) as unknown as AppConfig,
        subscribe: () => () => {},
      },
      userMotions: { current: () => ({ clips: [] }), subscribe: () => () => {} },
      motionSettings: {
        current: () => ({
          clipOverrides: {},
          addedVariants: {},
          disabledVariants: {},
          agentDisabled: [],
        }),
        subscribe: () => () => {},
      },
      getCloseness: () => "neutral",
      subscribeCloseness: () => () => {},
      resolveClipUrl: (file) => file,
      renderer: { setIdleVariants, setMotionRegistry, playMotion: vi.fn(() => null) },
      onMotionPreview: () => () => {},
      isAway: () => false,
      register: () => {},
    });

    expect(setMotionRegistry).toHaveBeenCalledExactlyOnceWith(BUILT_IN);
    expect(setIdleVariants).toHaveBeenCalledExactlyOnceWith([
      "/motions/calm.vrma",
      "/motions/idle_01.vrma",
    ]);
    expect(wiring.agentMotionIds()).toEqual(["happy"]);
  });

  it("clears the idle list when the projection has no idle entry", async () => {
    const h = await build({ motions: { happy: BUILT_IN.happy! } });

    expect(h.setIdleVariants).toHaveBeenCalledExactlyOnceWith([]);
  });

  it("applies the projected idle variants before the motion registry at boot and exposes the agent ids", async () => {
    const h = await build();

    expect(h.calls).toEqual(["setIdleVariants", "setMotionRegistry"]);
    expect(h.setIdleVariants).toHaveBeenCalledExactlyOnceWith([
      "/motions/calm.vrma",
      "/motions/idle_01.vrma",
    ]);
    expect(h.setMotionRegistry).toHaveBeenCalledExactlyOnceWith(BUILT_IN);
    expect(h.wiring.agentMotionIds()).toEqual(["happy"]);
  });

  it("re-sets the registry, the idle list and the vocabulary when the library or motion settings change", async () => {
    const h = await build();
    const heard = vi.fn();
    h.wiring.subscribe(heard);

    h.userMotions.add(
      [{ clipId: "cli1", file: "/app/motions/cli1.vrma", fileName: "wave.vrma" }],
      ["idle", "happy"],
    );
    await settle();

    expect(h.setMotionRegistry).toHaveBeenCalledTimes(2);
    expect(h.setIdleVariants).toHaveBeenCalledTimes(2);
    expect(h.wiring.agentMotionIds()).toEqual(["happy", "wave"]);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(h.setMotionRegistry.mock.calls.at(-1)![0].wave?.vrma_path).toBe(
      "/app/motions/cli1.vrma",
    );

    h.motionSettings.setOverride("happy", "cli1");
    await settle();

    expect(h.setMotionRegistry).toHaveBeenCalledTimes(3);
    expect(h.setIdleVariants).toHaveBeenCalledTimes(3);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(h.setMotionRegistry.mock.calls.at(-1)![0].happy).toEqual({
      vrma_path: "/app/motions/cli1.vrma",
      default_vrma_path: "/motions/happy.vrma",
      kind: "oneshot",
      loop: false,
      priority: 70,
      interrupt_policy: "replace",
    });
  });

  it("does not re-set the registry when only the vocabulary, closeness or an unrelated config section changes", async () => {
    const h = await build();
    const heard = vi.fn();
    h.wiring.subscribe(heard);

    h.motionSettings.setAgentEnabled("happy", false);
    await settle();

    expect(h.setMotionRegistry).toHaveBeenCalledTimes(1);
    expect(h.setIdleVariants).toHaveBeenCalledTimes(2);
    expect(h.wiring.agentMotionIds()).toEqual([]);
    expect(heard).toHaveBeenCalledTimes(1);

    h.setCloseness("closer");
    await settle();

    expect(h.setMotionRegistry).toHaveBeenCalledTimes(1);
    expect(h.setIdleVariants).toHaveBeenLastCalledWith([
      "/motions/calm.vrma",
      "/motions/idle_14.vrma",
    ]);
    expect(heard).toHaveBeenCalledTimes(1);

    h.changeOther();
    await settle();

    expect(h.setMotionRegistry).toHaveBeenCalledTimes(1);
    expect(h.setIdleVariants).toHaveBeenCalledTimes(3);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("re-applies when the motions config section changes and ignores other config sections", async () => {
    const h = await build();

    h.changeMotions({
      ...BUILT_IN,
      wave: {
        vrma_path: "/motions/wave.vrma",
        kind: "oneshot",
        loop: false,
        priority: 70,
        interrupt_policy: "replace",
      },
    });
    await settle();

    expect(h.setMotionRegistry).toHaveBeenCalledTimes(2);
    expect(h.setIdleVariants).toHaveBeenCalledTimes(2);
    expect(h.setMotionRegistry.mock.calls.at(-1)![0].wave?.vrma_path).toBe("/motions/wave.vrma");

    h.changeOther();
    await settle();

    expect(h.setMotionRegistry).toHaveBeenCalledTimes(2);
    expect(h.setIdleVariants).toHaveBeenCalledTimes(2);
  });

  it("plays a preview only for a known clip of a registered entry and while she is not away", async () => {
    const h = await build({
      clips: [
        { clipId: "cli1", file: "/app/motions/cli1.vrma", fileName: "wave.vrma" },
        { clipId: "cli2", file: "/app/motions/cli2.vrma", fileName: "spin.vrma" },
      ],
      configure: (settings) => {
        settings.setOverride("happy", "cli1");
        settings.addVariant("idle", "cli2");
      },
    });

    h.preview({ id: "happy", clip: "/app/motions/cli1.vrma" });
    h.preview({ id: "happy", clip: "/motions/happy.vrma" });
    h.preview({ id: "idle", clip: "/motions/idle_01.vrma" });
    h.preview({ id: "idle", clip: "/app/motions/cli2.vrma" });
    h.preview({ id: "spin", clip: "/app/motions/cli2.vrma" });
    h.preview({ id: "missing", clip: "/motions/happy.vrma" });
    h.preview({ id: "happy", clip: "/motions/other.vrma" });
    h.preview({ id: "happy", clip: "/app/motions/cli2.vrma" });
    h.setAway(true);
    h.preview({ id: "happy", clip: "/motions/happy.vrma" });

    expect(h.playMotion.mock.calls).toEqual([
      [{ id: "happy", clip: "/app/motions/cli1.vrma" }],
      [{ id: "happy", clip: "/motions/happy.vrma" }],
      [{ id: "idle", clip: "/motions/idle_01.vrma" }],
      [{ id: "idle", clip: "/app/motions/cli2.vrma" }],
      [{ id: "spin", clip: "/app/motions/cli2.vrma" }],
    ]);
  });

  describe("while she speaks", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("shows the entry's own idle clip while she speaks, holds the pool 2 s after a stop, and cancels the hold on a new start", async () => {
      const h = await build();
      h.setIdleVariants.mockClear();

      h.wiring.setSpeaking(true);
      h.wiring.setSpeaking(false);
      vi.advanceTimersByTime(1500);
      h.wiring.setSpeaking(true);
      vi.advanceTimersByTime(5000);
      h.wiring.setSpeaking(false);
      vi.advanceTimersByTime(1999);
      expect(h.setIdleVariants.mock.calls.map(([paths]) => paths)).toEqual([
        ["/motions/calm.vrma"],
      ]);

      vi.advanceTimersByTime(1);
      expect(h.setIdleVariants.mock.calls.map(([paths]) => paths)).toEqual([
        ["/motions/calm.vrma"],
        ["/motions/calm.vrma", "/motions/idle_01.vrma"],
      ]);
      h.dispose();
    });

    it("keeps the entry's own idle clip on a closeness change while she speaks, then returns to the new pool", async () => {
      const h = await build();
      h.wiring.setSpeaking(true);
      h.setIdleVariants.mockClear();

      h.setCloseness("closer");
      expect(h.setIdleVariants.mock.calls.map(([paths]) => paths)).toEqual([
        ["/motions/calm.vrma"],
      ]);

      h.wiring.setSpeaking(false);
      vi.advanceTimersByTime(2000);
      expect(h.setIdleVariants.mock.calls.map(([paths]) => paths)).toEqual([
        ["/motions/calm.vrma"],
        ["/motions/calm.vrma", "/motions/idle_14.vrma"],
      ]);
      h.dispose();
    });

    it("clears the speaking hold timer on dispose", async () => {
      const h = await build();
      h.wiring.setSpeaking(true);
      expect(h.setIdleVariants).toHaveBeenLastCalledWith(["/motions/calm.vrma"]);
      h.setIdleVariants.mockClear();

      h.wiring.setSpeaking(false);
      h.dispose();
      vi.advanceTimersByTime(5000);

      expect(h.setIdleVariants).not.toHaveBeenCalled();
    });
  });
});
