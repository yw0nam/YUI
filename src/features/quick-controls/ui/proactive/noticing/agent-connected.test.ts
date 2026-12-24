/** agent-connected.test.ts — whether her agent can write her lines on each chat transport. */

import { describe, expect, it } from "vitest";
import { createChatKeySettings } from "../../../../../settings/backend/api-key-settings";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { createAgentConnected } from "./agent-connected";

describe("createAgentConnected", () => {
  it("reads a configured Chat Completions backend and the degraded state", () => {
    const endpointsSettings = createEndpointsSettings();
    const chatKeySettings = createChatKeySettings();
    endpointsSettings.set({
      chat_api: "chat_completions",
      chat_base_url: "http://127.0.0.1:1234/v1",
    });
    let degraded = true;
    const chat = createAgentConnected({
      endpointsSettings,
      chatKeySettings,
      isDegraded: () => degraded,
    } as never);
    expect(chat.get()).toBe(false);
    degraded = false;
    expect(chat.get()).toBe(true);

    endpointsSettings.set({ chat_api: "chat_completions", chat_base_url: "" });
    expect(chat.get()).toBe(false);
  });
});
