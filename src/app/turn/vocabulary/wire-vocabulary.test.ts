import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../../config/load";
import type { EndpointsConfig, Posture, VoiceSchema } from "../../../contract";
import { createVoiceSchemaStore } from "../../../io/voice/voices/voice-schema-store";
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

const SBV2: EndpointsConfig = {
  chat_base_url: "http://chat.test/v1",
  stt_base_url: "http://stt.test/v1",
  tts_base_url: "http://tts.test",
  tts_provider: "style-bert-vits2",
  tts_model: "VoiceModel",
};

const styleSchema = (...styles: string[]): VoiceSchema => ({
  type: "object",
  properties: {
    style: {
      type: "string",
      enum: styles,
      description:
        "Voice style supported by the active Style-Bert-VITS2 model; never put the words to speak here",
    },
  },
  required: ["style"],
  additionalProperties: false,
});

/** The endpoints store and the motion catalog a window passes down, both observable. */
function harness(
  initial: EndpointsConfig,
  options: {
    resolvable?: readonly string[];
    voiceSchemaStore?: ReturnType<typeof createVoiceSchemaStore>;
  } = {},
) {
  let endpoints = initial;
  let agentIds: readonly string[] = ["wave"];
  let posture: Posture = { state: "standing" };
  let resolvable = new Set(options.resolvable ?? ["neutral", "happy"]);
  const endpointListeners = new Set<() => void>();
  const catalogListeners = new Set<() => void>();
  const postureListeners = new Set<(posture: Posture) => void>();
  const vrmLoadedListeners = new Set<() => void>();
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
    getPosture: () => posture,
    onPosture(listener) {
      postureListeners.add(listener);
      return () => postureListeners.delete(listener);
    },
    canResolveEmotion: (id) => resolvable.has(id),
    onVrmLoaded(cb) {
      vrmLoadedListeners.add(cb);
      return () => vrmLoadedListeners.delete(cb);
    },
    voiceSchemaStore: options.voiceSchemaStore ?? createVoiceSchemaStore(),
  });
  return {
    handle,
    setPosture(next: Posture) {
      posture = next;
      for (const listener of postureListeners) listener(next);
    },
    setResolvable(ids: readonly string[]) {
      resolvable = new Set(ids);
      for (const cb of vrmLoadedListeners) cb();
    },
    triggerVrmLoaded() {
      for (const cb of vrmLoadedListeners) cb();
    },
    postureListeners: () => postureListeners.size,
    vrmLoadedListeners: () => vrmLoadedListeners.size,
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
    expect(Object.keys(voice?.schema.properties ?? {})).toEqual(["tags", "scope", "style_caption"]);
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
      "scope",
      "style_caption",
    ]);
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

  it("publishes motionHold sitting or peeking, null for every other posture", () => {
    const { handle, setPosture } = harness(IRODORI);
    setPosture({ state: "sitting" });
    expect(handle.vocabulary().motionHold).toBe("sitting");
    setPosture({ state: "peeking" });
    expect(handle.vocabulary().motionHold).toBe("peeking");
    setPosture({ state: "standing" });
    expect(handle.vocabulary().motionHold).toBeNull();
  });

  it("announces when the body enters or leaves a held pose, not on another posture change", () => {
    const { handle, setPosture } = harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);

    setPosture({ state: "walking" });
    setPosture({ state: "dragging" });
    expect(heard).not.toHaveBeenCalled();

    setPosture({ state: "sitting" });
    setPosture({ state: "sitting" });
    setPosture({ state: "peeking" });
    setPosture({ state: "standing" });
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it("filters emotion ids through the body query and announces when a VRM load finishes", () => {
    const { handle, setResolvable } = harness(IRODORI, { resolvable: ["neutral"] });
    expect(handle.vocabulary().emotionIds).toEqual(["neutral"]);

    const heard = vi.fn();
    handle.subscribe(heard);
    setResolvable(["neutral", "happy"]);

    expect(heard).toHaveBeenCalledTimes(1);
    expect(handle.vocabulary().emotionIds).toEqual(["neutral", "happy"]);
  });

  it("carries a voice schema discovered from the server and announces each change", () => {
    const store = createVoiceSchemaStore();
    const scope = "style-bert-vits2\nhttp://tts.test\nVoiceModel";
    const { handle } = harness(SBV2, { voiceSchemaStore: store });
    expect(handle.vocabulary().voice).toBeNull();

    const heard = vi.fn();
    handle.subscribe(heard);
    store.set(scope, styleSchema("Happy"));

    expect(heard).toHaveBeenCalledTimes(1);
    expect(handle.vocabulary().voice?.schema).toEqual(styleSchema("Happy"));
    const firstId = handle.vocabulary().voice?.id;

    store.set(scope, styleSchema("Excited", "Happy"));

    expect(heard).toHaveBeenCalledTimes(2);
    expect(handle.vocabulary().voice?.schema).toEqual(styleSchema("Excited", "Happy"));
    expect(handle.vocabulary().voice?.id).not.toBe(firstId);
  });

  it("stops listening to the voice schema store on dispose", () => {
    const store = createVoiceSchemaStore();
    const scope = "style-bert-vits2\nhttp://tts.test\nVoiceModel";
    const { handle } = harness(SBV2, { voiceSchemaStore: store });
    const heard = vi.fn();
    handle.subscribe(heard);

    store.set(scope, styleSchema("Happy"));
    expect(heard).toHaveBeenCalledTimes(1);
    handle.dispose();
    store.set(scope, styleSchema("Sad"));

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("dispose unsubscribes the endpoints store, the catalog, posture and VRM loads", () => {
    const {
      handle,
      setEndpoints,
      changeAgentMotionIds,
      setPosture,
      triggerVrmLoaded,
      endpointListeners,
      catalogListeners,
      postureListeners,
      vrmLoadedListeners,
    } = harness(IRODORI);
    const heard = vi.fn();
    handle.subscribe(heard);
    expect(endpointListeners()).toBe(1);
    expect(catalogListeners()).toBe(1);
    expect(postureListeners()).toBe(1);
    expect(vrmLoadedListeners()).toBe(1);

    handle.dispose();

    expect(endpointListeners()).toBe(0);
    expect(catalogListeners()).toBe(0);
    expect(postureListeners()).toBe(0);
    expect(vrmLoadedListeners()).toBe(0);
    setEndpoints({ tts_model: "tts-1" });
    changeAgentMotionIds();
    setPosture({ state: "sitting" });
    triggerVrmLoaded();
    expect(heard).not.toHaveBeenCalled();
  });
});
