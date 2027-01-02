import { describe, expect, it, vi } from "vitest";
import type { VoiceSchema } from "../../../contract";
import { createAvatarTools } from "../../../io/chat/tools/avatar";
import type { ExpressVocabulary } from "../../../io/chat/vocabulary/express-vocabulary";
import type {
  WebSocketClient,
  WebSocketClientDeps,
} from "../../../io/chat/websocket/websocket-client";
import { createWebSocketStores } from "./websocket-stores";

describe("createWebSocketStores", () => {
  const VOICE_SCHEMA: VoiceSchema = {
    type: "object",
    properties: {
      directions: { type: "string", description: "how to speak", maxLength: 200 },
    },
    required: ["directions"],
    additionalProperties: false,
  };
  const PAYLOAD: ExpressVocabulary = {
    emotionIds: ["happy"],
    motionIds: ["wave"],
    motionHold: null,
    voice: { schema: VOICE_SCHEMA, id: "3fa9c1" },
  };

  function createStores() {
    const createClient = vi.fn(
      (_deps: WebSocketClientDeps) => ({ dispose: vi.fn() }) as unknown as WebSocketClient,
    );
    const register = vi.fn();
    const stores = createWebSocketStores({
      getEndpoints: () => ({ chat_base_url: "http://localhost:8646" }),
      getChatKey: async () => undefined,
      register,
      createClient,
    });
    return { stores, register, socketDeps: createClient.mock.calls[0]![0] };
  }

  it("serves an empty vocabulary until bind, then the bound one", () => {
    const { stores, socketDeps } = createStores();

    expect(socketDeps.vocabulary()).toEqual({
      emotion_ids: [],
      motion_ids: [],
      motion_hold: null,
      voice_schema: null,
      voice_spec_id: null,
    });

    stores.bind({ vocabulary: () => PAYLOAD, stopTurn: () => {} });
    expect(socketDeps.vocabulary()).toEqual({
      emotion_ids: ["happy"],
      motion_ids: ["wave"],
      motion_hold: null,
      voice_schema: VOICE_SCHEMA,
      voice_spec_id: "3fa9c1",
    });
  });

  it("declares no tools until bind, then the schemas of the bound avatar tools", () => {
    const { stores, socketDeps } = createStores();
    const avatarTools = createAvatarTools(
      () => null,
      async () => [],
    );

    expect(socketDeps.tools()).toEqual([]);

    stores.bind({ vocabulary: () => PAYLOAD, stopTurn: () => {}, windowTools: avatarTools });
    expect(socketDeps.tools()).toEqual(avatarTools.map((tool) => tool.definition));
  });

  it("declares no tools when bound with none", () => {
    const { stores, socketDeps } = createStores();

    stores.bind({ vocabulary: () => PAYLOAD, stopTurn: () => {} });
    expect(socketDeps.tools()).toEqual([]);
  });

  it("stops the bound turn only once the stop is bound, with no bridge", () => {
    const { stores } = createStores();
    const stop = vi.fn();

    expect(() => stores.stopTurn()).not.toThrow();
    expect(stop).not.toHaveBeenCalled();

    stores.bind({ vocabulary: () => PAYLOAD, stopTurn: stop });
    stores.stopTurn();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("registers the socket, the chat id, and the history", () => {
    const { register } = createStores();

    expect(register).toHaveBeenCalledTimes(3);
  });

  it("clears the bound vocabulary, tools and stop on unbind", () => {
    const { stores, socketDeps } = createStores();
    const stop = vi.fn();
    const avatarTools = createAvatarTools(
      () => null,
      async () => [],
    );
    stores.bind({ vocabulary: () => PAYLOAD, stopTurn: stop, windowTools: avatarTools });

    stores.unbind();

    expect(socketDeps.vocabulary()).toEqual({
      emotion_ids: [],
      motion_ids: [],
      motion_hold: null,
      voice_schema: null,
      voice_spec_id: null,
    });
    expect(socketDeps.tools()).toEqual([]);
    stores.stopTurn();
    expect(stop).not.toHaveBeenCalled();
  });
});
