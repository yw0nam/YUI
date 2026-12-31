// @vitest-environment jsdom
/**
 * A reply's synth failure offers to open voice settings under that reply's bubble once it ends, once a run.
 *
 * The notice is driven through the listener sets its `onSynthFailure` and `onUtteranceEnd` deps
 * receive, so the assertions cover what reaches the surfaces and the settings opener, skip the
 * greeting and the unified window without using the notice up, and stop after dispose.
 */

import { describe, expect, it, vi } from "vitest";
import type { UtteranceIdentity } from "../../../contract";
import { createSurfaces } from "../../../ui/surfaces/surfaces";
import { noTool } from "../../../ui/surfaces/test-helpers";
import { wireSynthFailureNotice } from "./wire-synth-failure-notice";

const REPLY = { turn_id: "7", event_name: "user.text_submitted" };
const GREETING = { turn_id: "1", event_name: "greeting" };
const BREAK_QUESTION = { turn_id: "2", event_name: "focus.break_ended" };
const REMINDER = { turn_id: "3", event_name: "backend.time_sensitive" };
const FOCUS_ENDED = { turn_id: "4", event_name: "focus.ended" };

function setup() {
  const failureListeners = new Set<() => void>();
  const endListeners = new Set<(identity: UtteranceIdentity) => void>();
  const surfaces = { showSpeechActions: vi.fn(), hideSpeech: vi.fn() };
  const openSettings = vi.fn();
  let unified = false;
  const notice = wireSynthFailureNotice({
    onSynthFailure: (cb) => {
      failureListeners.add(cb);
      return () => failureListeners.delete(cb);
    },
    onUtteranceEnd: (cb) => {
      endListeners.add(cb);
      return () => endListeners.delete(cb);
    },
    surfaces,
    openSettings,
    isUnifiedShown: () => unified,
    t: (key) => key,
  });
  return {
    notice,
    surfaces,
    openSettings,
    fail: () => {
      for (const cb of [...failureListeners]) cb();
    },
    end: (identity: UtteranceIdentity) => {
      for (const cb of [...endListeners]) cb(identity);
    },
    setUnified: (shown: boolean) => {
      unified = shown;
    },
  };
}

describe("wireSynthFailureNotice", () => {
  it("a reply's failure shows one action carrying the synth-failed label when the reply ends", () => {
    const s = setup();
    s.fail();
    expect(s.surfaces.showSpeechActions).not.toHaveBeenCalled();

    s.end(REPLY);

    expect(s.surfaces.showSpeechActions).toHaveBeenCalledOnce();
    const actions = s.surfaces.showSpeechActions.mock.calls[0][0];
    expect(actions).toHaveLength(1);
    expect(actions[0].label).toBe("voice.synth_failed_action");
  });

  it("the action's click hides the speech and opens the voice page", () => {
    const s = setup();
    s.fail();
    s.end(REPLY);
    const action = s.surfaces.showSpeechActions.mock.calls[0][0][0];
    action.onClick();

    expect(s.surfaces.hideSpeech).toHaveBeenCalledOnce();
    expect(s.openSettings).toHaveBeenCalledWith("voice");
    expect(s.surfaces.hideSpeech.mock.invocationCallOrder[0]).toBeLessThan(
      s.openSettings.mock.invocationCallOrder[0],
    );
  });

  it("a reply that synthesized fine shows nothing and keeps the notice for a later failure", () => {
    const s = setup();
    s.end(REPLY);
    expect(s.surfaces.showSpeechActions).not.toHaveBeenCalled();

    s.fail();
    s.end(REPLY);
    expect(s.surfaces.showSpeechActions).toHaveBeenCalledOnce();
  });

  it("a second reply failure in the same run shows nothing", () => {
    const s = setup();
    s.fail();
    s.end(REPLY);
    s.fail();
    s.end(REPLY);

    expect(s.surfaces.showSpeechActions).toHaveBeenCalledOnce();
  });

  it.each([
    ["a greeting", GREETING],
    ["the question at a break's end", BREAK_QUESTION],
    ["the reply to a Focus that ended", FOCUS_ENDED],
    ["a reminder the user asked for", REMINDER],
  ])("a failure of %s shows nothing, stays with that line, and keeps the notice", (_name, line) => {
    const s = setup();
    s.fail();
    s.end(line);
    s.end(REPLY);
    expect(s.surfaces.showSpeechActions).not.toHaveBeenCalled();

    s.fail();
    s.end(REPLY);
    expect(s.surfaces.showSpeechActions).toHaveBeenCalledOnce();
  });

  it("a failure while the unified window is shown shows nothing and keeps the notice for the next failure", () => {
    const s = setup();
    s.setUnified(true);
    s.fail();
    s.end(REPLY);
    expect(s.surfaces.showSpeechActions).not.toHaveBeenCalled();

    s.setUnified(false);
    s.fail();
    s.end(REPLY);
    expect(s.surfaces.showSpeechActions).toHaveBeenCalledOnce();
  });

  it("after dispose a failure shows nothing", () => {
    const s = setup();
    s.notice.dispose();
    s.fail();
    s.end(REPLY);

    expect(s.surfaces.showSpeechActions).not.toHaveBeenCalled();
  });

  it("leaves the buttons of a reminder that took the bubble before the reply's end", () => {
    const s = setup();
    const bubble = createSurfaces({ tool: noTool, mount: document.createElement("div") });
    s.surfaces.showSpeechActions.mockImplementation(bubble.showSpeechActions);
    for (const line of [REPLY, REMINDER]) {
      bubble.beginSpeech(line);
      bubble.pushSpeech("It is 3.", line);
      bubble.endSpeech();
    }
    bubble.showSpeechActions([{ label: "Got it", onClick: () => {} }], { for: REMINDER });

    s.fail();
    s.end(REPLY);

    expect(bubble.el.querySelector(".yui-bubble__speech-action button")?.textContent).toBe(
      "Got it",
    );
    bubble.dispose();
  });

  it("in Voice only, a second synth failure still reveals the reply through finishSpeech even without a repeat action", () => {
    vi.useFakeTimers();
    const mount = document.body.appendChild(document.createElement("div"));
    const surfaces = createSurfaces({
      tool: noTool,
      mount,
      compact: true,
      bubbleDisplay: () => "voice_only",
      voiceAvailable: () => true,
    });
    const failureListeners = new Set<() => void>();
    const endListeners = new Set<(identity: UtteranceIdentity) => void>();
    const notice = wireSynthFailureNotice({
      onSynthFailure: (cb) => {
        failureListeners.add(cb);
        return () => failureListeners.delete(cb);
      },
      onUtteranceEnd: (cb) => {
        endListeners.add(cb);
        return () => endListeners.delete(cb);
      },
      surfaces,
      openSettings: vi.fn(),
      isUnifiedShown: () => false,
      t: (key) => key,
    });
    const bubble = () => mount.querySelector<HTMLElement>(".yui-bubble")!;
    const actionBtn = () =>
      mount.querySelector<HTMLButtonElement>(".yui-bubble__speech-action button");

    // First failed reply: revealed and gets the one-time action.
    surfaces.beginSpeech(REPLY);
    surfaces.pushSpeech("First failed reply.");
    surfaces.endSpeech({ defer: true });
    for (const cb of failureListeners) cb();
    surfaces.finishSpeech({ played: false, failed: true });
    for (const cb of endListeners) cb(REPLY);
    vi.advanceTimersByTime(20);
    expect(bubble().classList.contains("is-visible")).toBe(true);
    expect(actionBtn()?.textContent).toBe("voice.synth_failed_action");

    // Second failed reply in the same run: action is throttled, yet the reply still reveals.
    surfaces.beginSpeech(REPLY);
    surfaces.pushSpeech("Second failed reply.");
    surfaces.endSpeech({ defer: true });
    expect(bubble().classList.contains("is-visible")).toBe(false);
    for (const cb of failureListeners) cb();
    surfaces.finishSpeech({ played: false, failed: true });
    for (const cb of endListeners) cb(REPLY);
    vi.advanceTimersByTime(20);
    expect(bubble().classList.contains("is-visible")).toBe(true);
    expect(actionBtn()).toBeNull();

    notice.dispose();
    surfaces.dispose();
    mount.remove();
    vi.useRealTimers();
  });
});
