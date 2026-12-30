// @vitest-environment jsdom
/** Tests for wireFillerPreview: bridge requests and answers, and Settings close ending the line. */

import { describe, expect, it } from "vitest";
import type { FillerPreview, FillerPreviewEnded } from "../../../io/bridge/settings-bridge";
import { createSettingsStores } from "../../../settings/settings-stores";
import { wireFillerPreview } from "./wire-filler-preview";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("wireFillerPreview", () => {
  it("ends the line and answers cut when Settings closes", async () => {
    const answers: FillerPreviewEnded[] = [];
    const events: string[] = [];
    let onRequest: ((request: FillerPreview) => void) | undefined;
    let closed: (() => void) | undefined;
    let settleLine!: (result: "cut") => void;
    const line = {
      done: new Promise<"played" | "silent" | "failed" | "cut">((resolve) => {
        settleLine = resolve;
      }),
      cancel: () => {
        events.push("cancel");
        settleLine("cut");
        return Promise.resolve();
      },
    };
    const wired = wireFillerPreview({
      boundId: null,
      bridge: {
        onFillerPreview: (cb) => {
          onRequest = cb;
          return () => {};
        },
        onFillerPreviewStop: () => () => {},
        emitFillerPreviewEnded: (ended) => answers.push(ended),
      },
      speech: {
        sayLine: (text) => {
          events.push(`say:${text}`);
          return line;
        },
      },
      voice: {
        voiceForEmotion: () => undefined,
        voiceStatus: () => "on",
        reconnectTts: async () => true,
      },
      settings: createSettingsStores(),
      isAway: () => false,
      availability: { isConversationFree: () => true },
      renderer: { showFaceIfResting: () => null },
      listenSettingsEnded: async (_label, cb) => {
        closed = cb;
        return () => {};
      },
    });
    await settle();

    onRequest!({ id: "a", text: "Line.", emotion: null, voiceOn: true });
    expect(events).toEqual(["say:Line."]);
    closed!();
    expect(events).toEqual(["say:Line.", "cancel"]);
    await settle();
    expect(answers).toEqual([{ id: "a", result: "cut" }]);
    wired.dispose();
  });
});
