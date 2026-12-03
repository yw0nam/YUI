/**
 * chat-client.live.test.ts — integration test running the streamChat adapter against real Hermes (:8643)
 * via the SecretProvider path. Not run in CI (depends on network/backend) — only when `YUI_LIVE=1`.
 *
 * Run:
 *   YUI_LIVE=1 YUI_CHAT_KEY=<API_SERVER_KEY> pnpm exec vitest run src/io/chat/stream/chat-client.live.test.ts
 *
 * What it proves: passing the key resolved from the config's SecretProvider into streamChat({ apiKey })
 * authenticates against the key-enforcing backend and the streaming response maps to ChatStreamEvent —
 * express is unregistered, so only speech_delta/done/completed arrive (expected).
 */

import { describe, expect, it } from "vitest";
import { CHAT_API_KEY_SECRET, plainSecretProvider } from "../../../config/secrets";
import type { EndpointsConfig } from "../../../contract";
import type { ChatStreamEvent } from "./chat-client";
import { streamChatForTest as streamChat } from "./test-helpers";

const LIVE = process.env.YUI_LIVE === "1";

// Real endpoints (same as configs/endpoints.json). The SDK appends /responses after baseURL → .../v1.
const endpoints: EndpointsConfig = {
  chat_base_url: "http://localhost:8643/v1",
  stt_base_url: "http://localhost:5517",
  tts_base_url: "http://localhost:8092",
};

describe.skipIf(!LIVE)("streamChat — LIVE Hermes (SecretProvider path)", () => {
  it("SecretProvider key → streamChat → maps the streamed response onto ChatStreamEvent", async () => {
    // dev SecretProvider: the real app swaps in a keychain implementation. Here it's injected from env.
    const secrets = plainSecretProvider({
      [CHAT_API_KEY_SECRET]: process.env.YUI_CHAT_KEY,
    });
    const apiKey = await secrets.get(CHAT_API_KEY_SECRET);
    // Any non-empty key from the environment is the behaviour; the test cannot know its value.
    expect(apiKey, "YUI_CHAT_KEY env가 있어야 함").toBeTruthy();

    const events: ChatStreamEvent[] = [];
    for await (const ev of streamChat(
      endpoints,
      { input: "한 문장으로 짧게 인사해줘." },
      { apiKey },
    )) {
      events.push(ev);
      if (ev.type === "speech_delta") process.stdout.write(ev.text);
    }
    process.stdout.write("\n");

    const types = events.map((e) => e.type);
    console.log("[live] event types:", types.join(" → "));
    expect(
      events.some((e) => e.type === "error"),
      "error 이벤트가 없어야 함",
    ).toBe(false);

    const completed = events.find((e) => e.type === "completed");
    expect(completed?.type).toBe("completed");
    const envelope = (completed as { envelope: { speech_text: string } }).envelope;
    console.log("[live] speech_text:", JSON.stringify(envelope.speech_text));
    expect(envelope.speech_text.length).toBeGreaterThan(0);
    expect(types).toContain("speech_delta");
    expect(types).toContain("speech_done");
  }, 60_000);

  it("a wrong key surfaces the 401 as an error event, not as silence", async () => {
    const events: ChatStreamEvent[] = [];
    for await (const ev of streamChat(
      endpoints,
      { input: "hi" },
      { apiKey: "definitely-wrong-key" },
    )) {
      events.push(ev);
    }
    // Key point: it emits an error instead of vanishing into an empty stream.
    expect(events.some((e) => e.type === "error")).toBe(true);
    expect(events.some((e) => e.type === "completed")).toBe(false);
  }, 30_000);
});

/** Consumes one turn to completion and returns the completed event (speech_text + responseId). */
async function runTurn(
  request: Parameters<typeof streamChat>[1],
  apiKey?: string,
): Promise<{ speech_text: string; responseId: string }> {
  let speech_text = "";
  let responseId = "";
  for await (const ev of streamChat(endpoints, request, { apiKey })) {
    if (ev.type === "error") throw new Error(`stream error: ${ev.message}`);
    if (ev.type === "completed") {
      speech_text = ev.envelope.speech_text;
      responseId = ev.responseId;
    }
  }
  return { speech_text, responseId };
}

describe.skipIf(!LIVE)("streamChat — LIVE previous_response_id conversation threading", () => {
  it("completed carries a resp_ id, and passing it back as previous_response_id recalls the previous turn", async () => {
    const apiKey = process.env.YUI_CHAT_KEY;
    // Any non-empty key from the environment is the behaviour; the test cannot know its value.
    expect(apiKey, "YUI_CHAT_KEY env가 있어야 함").toBeTruthy();

    const turn1 = await runTurn(
      { input: "내 이름은 철수야. 기억해둬. 한 문장으로 짧게 답해줘." },
      apiKey,
    );
    console.log("[live] turn1 responseId:", turn1.responseId);
    // Whether the completed event surfaces response.id — the foundation of threading.
    expect(turn1.responseId, "completed가 response.id를 실어야 함").toMatch(/^resp_/);

    // Same thread (passing previous_response_id) → recalls the name from the previous turn.
    const withThread = await runTurn(
      { input: "내 이름이 뭐야? 한 단어로 답해줘.", previous_response_id: turn1.responseId },
      apiKey,
    );
    console.log("[live] with-thread:", JSON.stringify(withThread.speech_text));
    expect(withThread.speech_text).toContain("철수");
    // The recall response must also carry its own resp_ id so the chain can continue.
    expect(withThread.responseId).toMatch(/^resp_/);
  }, 90_000);
});

describe.skipIf(!LIVE)("streamChat — LIVE reasoning.effort acceptance", () => {
  it.each([
    "none",
    "minimal",
  ] as const)("accepts reasoning_effort '%s' through to completed without error", async (effort) => {
    const apiKey = process.env.YUI_CHAT_KEY;
    // Any non-empty key from the environment is the behaviour; the test cannot know its value.
    expect(apiKey, "YUI_CHAT_KEY env가 있어야 함").toBeTruthy();
    const events: ChatStreamEvent[] = [];
    for await (const ev of streamChat(
      endpoints,
      { input: "한 문장으로 짧게 인사해줘.", reasoning_effort: effort },
      { apiKey },
    )) {
      events.push(ev);
    }
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "completed")).toBe(true);
  }, 60_000);
});
