// @vitest-environment jsdom
/**
 * A reply the voice server could not speak offers Reconnect under its bubble once it ends, once per
 * outage.
 *
 * The notice is driven through the listener sets its reach and utterance deps receive, so the
 * assertions cover what reaches the surfaces and what Reconnect does with the check's answer.
 */

import { describe, expect, it, vi } from "vitest";
import type { UtteranceIdentity } from "../../../contract";
import { createTurnNotice } from "../../../ui/chips/turn-notice";
import { createSurfaces, type Surfaces } from "../../../ui/surfaces/surfaces";
import { noTool } from "../../../ui/surfaces/test-helpers";
import { wireTtsUnreachableNotice } from "./wire-tts-unreachable-notice";

const REPLY = { turn_id: "7", event_name: "user.text_submitted" };
const GREETING = { turn_id: "1", event_name: "greeting" };
const REMINDER = { turn_id: "8", event_name: "backend.time_sensitive" };
const OFFER = "voice.unreachable_action";

/** Her routed bubble, with the line she says and the buttons it shows. */
function realBubble() {
  const surfaces = createSurfaces({ tool: noTool, mount: document.createElement("div") });
  return {
    surfaces,
    say(identity: UtteranceIdentity): void {
      surfaces.beginSpeech(identity);
      surfaces.pushSpeech("It is 3.", identity);
      surfaces.endSpeech();
    },
    buttons: () =>
      [...surfaces.el.querySelectorAll(".yui-bubble__speech-action button")].map(
        (button) => button.textContent,
      ),
  };
}

function setup(bubble?: Pick<Surfaces, "showSpeechActions">) {
  const reachListeners = new Set<(reach: "ok" | "unreachable") => void>();
  const startListeners = new Set<() => void>();
  const endListeners = new Set<(identity: UtteranceIdentity) => void>();
  const surfaces = {
    showSpeechActions: vi.fn<Surfaces["showSpeechActions"]>((...args) =>
      bubble?.showSpeechActions(...args),
    ),
  };
  let settle: (reached: boolean) => void = () => {};
  const reconnect = vi.fn(
    () =>
      new Promise<boolean>((resolve) => {
        settle = resolve;
      }),
  );
  let unified = false;
  const turnNotice = createTurnNotice();
  const notice = wireTtsUnreachableNotice({
    onTtsReach: (cb) => {
      reachListeners.add(cb);
      return () => reachListeners.delete(cb);
    },
    onUtteranceStart: (cb) => {
      startListeners.add(cb);
      return () => startListeners.delete(cb);
    },
    onUtteranceEnd: (cb) => {
      endListeners.add(cb);
      return () => endListeners.delete(cb);
    },
    reconnect,
    surfaces,
    turnNotice,
    isUnifiedShown: () => unified,
    t: (key) => key,
  });
  return {
    notice,
    surfaces,
    turnNotice,
    reconnect,
    reach: (reach: "ok" | "unreachable") => {
      for (const cb of [...reachListeners]) cb(reach);
    },
    start: () => {
      for (const cb of [...startListeners]) cb();
    },
    end: (identity: UtteranceIdentity) => {
      for (const cb of [...endListeners]) cb(identity);
    },
    settle: async (reached: boolean) => {
      settle(reached);
      await Promise.resolve();
    },
    setUnified: (shown: boolean) => {
      unified = shown;
    },
    labels: () =>
      surfaces.showSpeechActions.mock.calls.map((call) =>
        call[0].map((a) => (a.busy ? `${a.label} (busy)` : a.label)),
      ),
    click: () => surfaces.showSpeechActions.mock.lastCall![0][0]!.onClick(),
  };
}

describe("wireTtsUnreachableNotice", () => {
  it("offers Reconnect once per outage, and again after an ok reach and a new outage", () => {
    const s = setup();
    s.reach("unreachable");
    s.end(REPLY);
    s.reach("unreachable");
    s.end(REPLY);
    expect(s.labels()).toEqual([[OFFER]]);

    s.reach("ok");
    s.reach("unreachable");
    s.end(REPLY);
    expect(s.labels()).toEqual([[OFFER], [OFFER]]);
  });

  it.each([
    ["the greeting", GREETING, false],
    ["a reply while the unified window is shown", REPLY, true],
  ])("shows nothing at the end of %s", (_l, identity, unified) => {
    const s = setup();
    s.setUnified(unified);
    s.reach("unreachable");
    s.end(identity);

    expect(s.surfaces.showSpeechActions).not.toHaveBeenCalled();
  });

  it.each([
    ["a reminder", "backend.time_sensitive"],
    ["the question at a break's end", "focus.break_ended"],
    ["the reply to a Focus that ended", "focus.ended"],
  ])("leaves the own buttons of %s alone, and offers at the next reply the server did not answer", (_l, event_name) => {
    const s = setup();
    s.reach("unreachable");
    s.end({ turn_id: "9", event_name });
    const atLine = s.labels();
    s.reach("unreachable");
    s.end(REPLY);

    expect([atLine, s.labels()]).toEqual([[], [[OFFER]]]);
  });

  it("leaves the buttons of a reminder that took the bubble before the reply's end", () => {
    const b = realBubble();
    const s = setup(b.surfaces);
    b.say(REPLY);
    b.say(REMINDER);
    b.surfaces.showSpeechActions([{ label: "Got it", onClick: () => {} }], { for: REMINDER });

    s.reach("unreachable");
    s.end(REPLY);

    expect(b.buttons()).toEqual(["Got it"]);
    b.surfaces.dispose();
  });

  it("shows nothing at a reply's end when an ok reach followed a prewarm's unreachable one", () => {
    const s = setup();
    s.reach("unreachable");
    s.reach("ok");
    s.end(REPLY);

    expect(s.surfaces.showSpeechActions).not.toHaveBeenCalled();
  });

  it.each([
    ["a reached server clears the actions", true, []],
    ["an unreached server offers Reconnect again", false, [OFFER]],
  ])("Reconnect shows Connecting… while it checks; %s", async (_l, reached, after) => {
    const s = setup();
    s.reach("unreachable");
    s.end(REPLY);

    s.click();
    expect(s.reconnect).toHaveBeenCalledOnce();
    await s.settle(reached);

    expect(s.labels()).toEqual([[OFFER], ["svc.chat_status_connecting (busy)"], after]);
  });

  it("leaves the actions to new speech that starts while Reconnect checks", async () => {
    const s = setup();
    s.reach("unreachable");
    s.end(REPLY);
    s.click();

    s.start();
    await s.settle(true);

    expect(s.labels()).toEqual([[OFFER], ["svc.chat_status_connecting (busy)"]]);
  });

  it("posts a status-label failure notice with Reconnect on outage and clears it on ok reach", () => {
    const s = setup();
    s.reach("unreachable");
    s.end(REPLY);

    expect(s.turnNotice.get()).toMatchObject({
      message: "voice.unreachable_message",
      wrap: true,
      closed: true,
      action: { label: "voice.unreachable_reconnect" },
    });

    s.reach("ok");
    expect(s.turnNotice.get()).toBeNull();
    s.turnNotice.dispose();
  });

  it("re-posts the status-label notice when Reconnect fails and leaves unrelated notices alone", async () => {
    const s = setup();
    s.reach("unreachable");
    s.end(REPLY);

    const posted = s.turnNotice.get();
    expect(posted?.action?.label).toBe("voice.unreachable_reconnect");
    // Status label clears the turn notice on action click before invoking onClick.
    s.turnNotice.clear();
    posted!.action!.onClick();
    expect(s.reconnect).toHaveBeenCalledOnce();
    await s.settle(false);

    // Pressed on the label itself, so its answer opens there.
    expect(s.turnNotice.get()).toMatchObject({
      message: "voice.unreachable_message",
      closed: false,
      action: { label: "voice.unreachable_reconnect" },
    });

    const unrelated = { message: "Screen recording blocked" };
    s.turnNotice.show(unrelated);
    s.reach("ok");
    expect(s.turnNotice.get()).toBe(unrelated);
    s.turnNotice.dispose();
  });

  it("skips posting the status-label notice when another failure notice is already shown, keeping the bubble action", () => {
    const s = setup();
    const existing = { message: "Turn failed" };
    s.turnNotice.show(existing);

    s.reach("unreachable");
    s.end(REPLY);

    expect(s.turnNotice.get()).toBe(existing);
    expect(s.labels()).toEqual([[OFFER]]);
    s.turnNotice.dispose();
  });
});
