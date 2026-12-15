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

/** The endpoints store and the motion catalog a window passes down, both observable. */
function harness(initial: EndpointsConfig) {
  let endpoints = initial;
  let agentIds: readonly string[] = ["wave"];
  const endpointListeners = new Set<() => void>();
  const catalogListeners = new Set<() => void>();
  const handle = wireVocabulary({
    getConfig: () => CFG,
    getEndpoints: () => endpoints,
    endpointsSettings: {
      subscribe(cb) {
        endpointListeners.add(cb);
        return () => endpointListeners.delete(cb);
      },
    },
    motionCatalog: {
      agentMotionIds: () => agentIds,
      subscribe(cb) {
        catalogListeners.add(cb);
        return () => catalogListeners.delete(cb);
      },
    },
  });
  return {
    handle,
    setEndpoints(next: Partial<EndpointsConfig>) {
      endpoints = { ...endpoints, ...next };
      for (const cb of endpointListeners) cb();
    },
    setAgentMotionIds(next: readonly string[]) {
      agentIds = next;
      for (const cb of catalogListeners) cb();
    },
    changeAgentMotionIds() {
      for (const cb of catalogListeners) cb();
    },
    endpointListeners: () => endpointListeners.size,
    catalogListeners: () => catalogListeners.size,
  };
}

describe("wireVocabulary", () => {
  it("publishes the adapter's voice schema for the live provider and model", () => {
    const { handle } = harness(IRODORI);

    const voice = handle.vocabulary().voice;
    expect(Object.keys(voice?.schema.properties ?? {})).toEqual(["tags", "caption"]);
  });

  it("follows a provider and model change from the endpoints store, announcing each", () => {
    const { handle, setEndpoints } = harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);

    setEndpoints({ tts_provider: "openai", tts_model: "gpt-4o-mini-tts" });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(Object.keys(handle.vocabulary().voice?.schema.properties ?? {})).toEqual([
      "instructions",
    ]);

    setEndpoints({ tts_model: "tts-1" });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(handle.vocabulary().voice).toBeNull();
  });

  it("derives the motion vocabulary from the catalog's agent motion ids", () => {
    const { handle, setAgentMotionIds } = harness(IRODORI);
    expect(handle.vocabulary().motionIds).toEqual(["wave"]);

    setAgentMotionIds(["wave", "dance"]);

    expect(handle.vocabulary().motionIds).toEqual(["wave", "dance"]);
  });

  it("announces on a config change", () => {
    const { handle } = harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);

    handle.onConfigChange();

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("announces when the catalog's agent motion ids change", () => {
    const { handle, changeAgentMotionIds } = harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);

    changeAgentMotionIds();

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("dispose unsubscribes the endpoints store and the catalog", () => {
    const { handle, setEndpoints, changeAgentMotionIds, endpointListeners, catalogListeners } =
      harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);
    expect(endpointListeners()).toBe(1);
    expect(catalogListeners()).toBe(1);

    handle.dispose();

    expect(endpointListeners()).toBe(0);
    expect(catalogListeners()).toBe(0);
    setEndpoints({ tts_model: "tts-1" });
    changeAgentMotionIds();
    expect(heard).not.toHaveBeenCalled();
  });
});
