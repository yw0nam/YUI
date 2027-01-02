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
import { defaultQcArgs, makeVoiceOutput } from "../../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => setLocale("en"));

const mounted: ReturnType<typeof createQuickControls>[] = [];

afterEach(() => {
  act(() => {
    while (mounted.length > 0) mounted.pop()?.dispose();
  });
  document.body.innerHTML = "";
});

const REFUSED = "The server refused the key";

/** Dispose a panel mid-test and keep afterEach from disposing it again. */
function disposeNow(qc: ReturnType<typeof createQuickControls>) {
  const index = mounted.indexOf(qc);
  if (index >= 0) mounted.splice(index, 1);
  act(() => qc.dispose());
}

async function open(o: { tts?: ServerCheck; stt?: ServerCheck; speak?: boolean; mic?: boolean }) {
  return openWith({
    tts: async () => o.tts ?? { kind: "ok" },
    stt: async () => o.stt ?? { kind: "ok" },
    speak: o.speak,
    mic: o.mic,
  });
}

async function openWith(o: {
  tts: () => Promise<ServerCheck | null>;
  stt: () => Promise<ServerCheck | null>;
  speak?: boolean;
  mic?: boolean;
}) {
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
    voiceOutput: makeVoiceOutput(createFlagSettings(o.speak ?? true)),
    getEndpoints: (): EndpointsConfig => ({
      chat_base_url: "http://127.0.0.1:11434/v1",
      stt_base_url: "http://stt.test/v1",
      tts_base_url: "http://tts.test/v1",
      tts_provider: "openai",
    }),
    checkTtsServer: o.tts,
    checkSttServer: o.stt,
  });
  mounted.push(qc);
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

const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 0)));

it("says beside Speak replies aloud that the voice server refused the key", async () => {
  const { seen, value, panel } = await open({ tts: { kind: "refused" } });

  expect(seen()).toEqual([expect.stringContaining(REFUSED)]);
  expect(value(".yui-voice-server")).not.toContain("connected");

  const change = [...panel.querySelectorAll("button")].find(
    (b) => b.textContent === "Change key" && !b.closest("details:not([open])"),
  )!;
  act(() => change.click());
  expect(document.activeElement?.id).toBe("yui-ttskey-input");
});

it("says nothing about the voice server while replies are not spoken", async () => {
  const { seen } = await open({ tts: { kind: "refused" }, speak: false });

  expect(seen()).toEqual([]);
});

it("reads the server as connected only after it answered, with no line at rest", async () => {
  const { seen, value } = await open({});

  expect(seen()).toEqual([]);
  expect(value(".yui-voice-server")).toContain("connected");
});

it("says beside Listen on the mic that the speech recognition server is out of reach, only while the mic listens", async () => {
  const off = await open({ stt: { kind: "unreachable" } });
  expect(off.seen()).toEqual([]);
  disposeNow(off.qc);

  const on = await open({ stt: { kind: "unreachable" }, mic: true });
  expect(on.seen()).toEqual([expect.stringContaining("stt.test")]);
});

it("keeps the line mounted and hidden before a failure, so its live region reads the failure out", async () => {
  const pending: ((r: ServerCheck | null) => void)[] = [];
  const { panel } = await openWith({
    tts: () => new Promise<ServerCheck | null>((resolve) => pending.push(resolve)),
    stt: async () => ({ kind: "ok" }),
  });
  const line = panel.querySelector(".yui-tts-switch")!.closest(".yui-row")!
    .nextElementSibling as HTMLElement;
  expect(line.classList.contains("yui-chat-status")).toBe(true);
  expect(line.hidden).toBe(true);

  act(() => pending[0]?.({ kind: "refused" }));
  await settle();

  expect(line.hidden).toBe(false);
  expect(line.textContent).toContain(REFUSED);
});

it("does not read the voice server as connected before the check answers", async () => {
  const pending: ((r: ServerCheck | null) => void)[] = [];
  const { value } = await openWith({
    tts: () => new Promise<ServerCheck | null>((resolve) => pending.push(resolve)),
    stt: async () => ({ kind: "ok" }),
  });
  expect(value(".yui-voice-server")).not.toContain("connected");
});

it("keeps the failed line and its Reconnect button while the check runs again", async () => {
  const pending: ((r: ServerCheck | null) => void)[] = [];
  let calls = 0;
  const { panel } = await openWith({
    tts: () => {
      calls += 1;
      return calls === 1
        ? Promise.resolve({ kind: "unreachable" })
        : new Promise<ServerCheck | null>((resolve) => pending.push(resolve));
    },
    stt: async () => ({ kind: "ok" }),
  });
  await settle();
  await settle();
  const line = panel.querySelector(".yui-tts-switch")!.closest(".yui-row")!
    .nextElementSibling as HTMLElement;
  expect(line.classList.contains("yui-chat-status")).toBe(true);
  expect(line.hidden).toBe(false);
  const action = line.querySelector<HTMLButtonElement>(".yui-chat-status__action")!;
  expect(action.textContent).toBe("Reconnect");

  act(() => {
    action.focus();
    action.click();
  });

  expect(line.isConnected).toBe(true);
  expect(line.hidden).toBe(false);
  expect(line.contains(action)).toBe(true);
  expect(document.activeElement).toBe(action);

  act(() => pending[0]?.({ kind: "ok" }));
  await settle();
  await settle();
  expect(line.hidden).toBe(true);
});
