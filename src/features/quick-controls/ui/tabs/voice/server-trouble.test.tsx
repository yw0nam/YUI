// @vitest-environment jsdom
// A voice or speech recognition server that fails: the Voice tab says so beside the switch that
// needs it, with the folds closed, and the server's row never reads as connected.

import { act } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { EndpointsConfig } from "../../../../../contract";
import type { ServerCheck } from "../../../../../io/http/server-check";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { createFlagSettings } from "../../../../../settings/persisted-store";
import { createVoiceInputStatus } from "../../../../../ui/chips/voice-input-status";
import { setLocale } from "../../../../../ui/i18n";
import { createQuickControls } from "../../quick-controls";
import { defaultQcArgs } from "../../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => setLocale("en"));

afterEach(() => {
  document.body.innerHTML = "";
});

const REFUSED = "The server refused the key";

async function open(o: { tts?: ServerCheck; stt?: ServerCheck; speak?: boolean; mic?: boolean }) {
  const mount = document.body.appendChild(document.createElement("div"));
  const args = defaultQcArgs(mount);
  const endpointsSettings = createEndpointsSettings();
  endpointsSettings.set({ tts_provider: "openai", tts_base_url: "http://tts.test/v1" });
  const voiceStatus = createVoiceInputStatus();
  if (o.mic) voiceStatus.set("listening");
  const qc = createQuickControls({
    ...args,
    voiceStatus,
    endpointsSettings,
    ttsSettings: createFlagSettings(o.speak ?? true),
    getEndpoints: (): EndpointsConfig => ({
      chat_base_url: "http://127.0.0.1:11434/v1",
      stt_base_url: "http://stt.test/v1",
      tts_base_url: "http://tts.test/v1",
      tts_provider: "openai",
    }),
    checkTtsServer: async () => o.tts ?? { kind: "ok" },
    checkSttServer: async () => o.stt ?? { kind: "ok" },
  });
  await act(async () => qc.open({ page: "voice" }));
  const panel = qc.el.querySelector<HTMLElement>("#yui-panel-voice")!;
  /** The failure lines a user sees with every fold closed. */
  const seen = () =>
    [...panel.querySelectorAll<HTMLElement>(".yui-chat-status")]
      .filter((line) => !line.hidden && !line.closest("details:not([open])"))
      .map((line) => line.querySelector(".yui-chat-status__text")!.textContent);
  const value = (row: string) =>
    panel.querySelector(`${row} .yui-disclosure-row__value`)?.textContent ?? "";
  return { qc, panel, seen, value };
}

it("says beside Speak replies aloud that the voice server refused the key", async () => {
  const { qc, seen, value, panel } = await open({ tts: { kind: "refused" } });

  expect(seen()).toEqual([expect.stringContaining(REFUSED)]);
  expect(value(".yui-voice-server")).not.toContain("connected");

  const change = [...panel.querySelectorAll("button")].find(
    (b) => b.textContent === "Change key" && !b.closest("details:not([open])"),
  )!;
  act(() => change.click());
  expect(document.activeElement?.id).toBe("yui-ttskey-input");
  qc.dispose();
});

it("says nothing about the voice server while replies are not spoken", async () => {
  const { qc, seen } = await open({ tts: { kind: "refused" }, speak: false });

  expect(seen()).toEqual([]);
  qc.dispose();
});

it("reads the server as connected only after it answered, with no line at rest", async () => {
  const { qc, seen, value } = await open({});

  expect(seen()).toEqual([]);
  expect(value(".yui-voice-server")).toContain("connected");
  qc.dispose();
});

it("says beside Listen on the mic that the speech recognition server is out of reach, only while the mic listens", async () => {
  const off = await open({ stt: { kind: "unreachable" } });
  expect(off.seen()).toEqual([]);
  off.qc.dispose();

  const on = await open({ stt: { kind: "unreachable" }, mic: true });
  expect(on.seen()).toEqual([expect.stringContaining("stt.test")]);
  on.qc.dispose();
});
