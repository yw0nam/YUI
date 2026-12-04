import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../../config/load";
import type { EndpointsConfig } from "../../../contract";
import { TTS_ADAPTERS } from "../../../io/voice/tts-providers/tts-adapters";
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
      get: () => ({ disabled: [] }),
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
    changeExpressMotions() {
      for (const cb of motionListeners) cb();
    },
    endpointListeners: () => endpointListeners.size,
    motionListeners: () => motionListeners.size,
  };
}

describe("wireVocabulary", () => {
  it("publishes the adapter's voice spec for the live provider and model", () => {
    const { handle } = harness(IRODORI);

    expect(handle.vocabulary().voice).toEqual(
      TTS_ADAPTERS.irodori.voiceSpec({ model: "irodori-tts" }),
    );
  });

  it("follows a provider and model change from the endpoints store, announcing each", () => {
    const { handle, setEndpoints } = harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);

    setEndpoints({ tts_provider: "openai", tts_model: "gpt-4o-mini-tts" });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(handle.vocabulary().voice).toEqual(
      TTS_ADAPTERS.openai.voiceSpec({ model: "gpt-4o-mini-tts" }),
    );

    setEndpoints({ tts_model: "tts-1" });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(handle.vocabulary().voice).toBeNull();
  });

  it("announces on a config change", () => {
    const { handle } = harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);

    handle.onConfigChange(CFG, new Set(["motions"]));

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
