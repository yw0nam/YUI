import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../../config/load";
import type { EndpointsConfig } from "../../../contract";
import { wireVocabulary } from "./wire-vocabulary";

const CFG = {
  emotionRegistry: { neutral: {}, happy: {} },
  motions: {
    wave: {
      vrma_path: "/motions/wave.vrma",
      kind: "oneshot",
      loop: false,
      priority: 10,
      interrupt_policy: "replace",
    },
    idle: {
      vrma_path: "/motions/idle.vrma",
      kind: "ambient",
      loop: true,
      priority: 1,
      interrupt_policy: "ignore",
    },
  },
} as unknown as AppConfig;

const IRODORI: EndpointsConfig = {
  chat_base_url: "http://chat.test/v1",
  stt_base_url: "http://stt.test/v1",
  tts_base_url: "http://tts.test",
  tts_provider: "irodori",
  tts_model: "irodori-tts",
};

/** The endpoints store and the motion selection a window passes down, both observable. */
function harness(initial: EndpointsConfig) {
  let endpoints = initial;
  let disabled: string[] = [];
  const endpointListeners = new Set<() => void>();
  const motionListeners = new Set<() => void>();
  const handle = wireVocabulary({
    getConfig: () => CFG,
    getEndpoints: () => endpoints,
    endpointsSettings: {
      subscribe(cb) {
        endpointListeners.add(cb);
        return () => endpointListeners.delete(cb);
      },
    },
    expressMotionSettings: {
      get: () => ({ disabled }),
      subscribe(cb) {
        motionListeners.add(cb);
        return () => motionListeners.delete(cb);
      },
    },
  });
  return {
    handle,
    setEndpoints(next: Partial<EndpointsConfig>) {
      endpoints = { ...endpoints, ...next };
      for (const cb of endpointListeners) cb();
    },
    setDisabled(next: string[]) {
      disabled = next;
      for (const cb of motionListeners) cb();
    },
    changeExpressMotions() {
      for (const cb of motionListeners) cb();
    },
    endpointListeners: () => endpointListeners.size,
    motionListeners: () => motionListeners.size,
  };
}

describe("wireVocabulary", () => {
  it("publishes the adapter's voice schema for the live provider and model", () => {
    const { handle } = harness(IRODORI);

    const voice = handle.vocabulary().voice;
    expect(Object.keys(voice?.schema.properties ?? {})).toEqual(["tags", "caption"]);
  });

  it("follows a provider change from the endpoints store, announcing each", () => {
    const { handle, setEndpoints } = harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);

    setEndpoints({ tts_provider: "openai", tts_model: "gpt-4o-mini-tts" });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(Object.keys(handle.vocabulary().voice?.schema.properties ?? {})).toEqual([
      "instructions",
    ]);

    setEndpoints({ tts_provider: "irodori" });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(Object.keys(handle.vocabulary().voice?.schema.properties ?? {})).toEqual([
      "tags",
      "caption",
    ]);
  });

  it("derives the motion vocabulary against the live expression-motion selection", () => {
    const { handle, setDisabled } = harness(IRODORI);
    expect(handle.vocabulary().motionIds).toContain("wave");

    setDisabled(["wave"]);

    expect(handle.vocabulary().motionIds).not.toContain("wave");
  });

  it("announces on a config change", () => {
    const { handle } = harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);

    handle.onConfigChange();

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("announces when the expression-motion selection changes", () => {
    const { handle, changeExpressMotions } = harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);

    changeExpressMotions();

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("dispose unsubscribes the endpoints store and the selection", () => {
    const { handle, setEndpoints, changeExpressMotions, endpointListeners, motionListeners } =
      harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);
    expect(endpointListeners()).toBe(1);
    expect(motionListeners()).toBe(1);

    handle.dispose();

    expect(endpointListeners()).toBe(0);
    expect(motionListeners()).toBe(0);
    setEndpoints({ tts_model: "tts-1" });
    changeExpressMotions();
    expect(heard).not.toHaveBeenCalled();
  });
});
