/**
 * user-input-source.test.ts — user.text_submitted + user.voice_segment_ready producers.
 *
 * Locks:
 *  - submit(text) pushes a well-formed user.text_submitted envelope.
 *  - submitVoice(text) pushes a user.voice_segment_ready envelope with text payload.
 *  - voice envelope: source=user_input_source, dnd_override=true.
 *  - payload shape: { text }.
 */

import { describe, expect, it, vi } from "vitest";
import type { BusEnvelope, EventBus } from "../core/event-bus";
import { createUserInputSource } from "./user-input-source";

function fakeBus(): { bus: EventBus; pushed: BusEnvelope[] } {
  const pushed: BusEnvelope[] = [];
  const bus: EventBus = {
    push: vi.fn((e: BusEnvelope) => {
      pushed.push(e);
      return true;
    }),
    pop: () => null,
    snapshot: () => [],
  };
  return { bus, pushed };
}

describe("user_input_source — submit", () => {
  it("pushes a user.text_submitted envelope with dnd_override and payload.text", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submit("안녕");
    expect(pushed).toHaveLength(1);
    const e = pushed[0];
    expect(e.source).toBe("user_input_source");
    expect(e.event_name).toBe("user.text_submitted");
    expect(e.dnd_override).toBe(true);
    expect(e.payload?.text).toBe("안녕");
    expect(typeof e.ts).toBe("number");
  });

  it("a routed message carries its send id and mention with a fresh ts", () => {
    const { bus, pushed } = fakeBus();
    const before = Date.now();
    createUserInputSource(bus).submit("hi", [], { mention: "character", sendId: "s1" });
    expect(pushed[0].payload).toEqual({ text: "hi", send_id: "s1", mention: "character" });
    expect(pushed[0].ts).toBeGreaterThanOrEqual(before);
  });

  it.each([
    [{ sendId: "s1" }, { text: "hi", send_id: "s1" }],
    [
      { sendId: "s1", via: "voice" as const },
      { text: "hi", send_id: "s1", via: "voice" },
    ],
  ])("a routed message without a mention carries only its send id and via %j", (routed, payload) => {
    const { bus, pushed } = fakeBus();
    createUserInputSource(bus).submit("hi", [], routed);
    expect(pushed[0].payload).toEqual(payload);
  });

  it("a Skill command's message carries its skill, its text empty or not", () => {
    const { bus, pushed } = fakeBus();
    const skill = { name: "add-plugin", body: "Add a plugin.", args: "vault" };
    const thread = { id: "gmail:18c2", source: "gmail", title: "Quote reply" };
    const src = createUserInputSource(bus);
    src.submit("vault", [], { mention: "character", sendId: "s1" }, [thread], skill);
    src.submit("", [], undefined, undefined, skill);
    expect(pushed.map((e) => e.payload)).toEqual([
      {
        text: "vault",
        send_id: "s1",
        mention: "character",
        threads_attached: [thread],
        skill,
      },
      { text: "", skill },
    ]);
  });

  it("ignores empty / whitespace-only text", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submit("");
    src.submit("   ");
    expect(pushed).toHaveLength(0);
  });

  it("trims surrounding whitespace from text", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submit("  hi  ");
    expect(pushed[0].payload?.text).toBe("hi");
  });
});

describe("user_input_source — submit with images", () => {
  const URL = "data:image/png;base64,AAA";

  it("carries images on the payload alongside text", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submit("hi", [URL]);
    expect(pushed).toHaveLength(1);
    expect(pushed[0].payload?.text).toBe("hi");
    expect(pushed[0].payload?.images).toEqual([URL]);
  });

  it("pushes images-only submit with empty text", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submit("", [URL]);
    expect(pushed).toHaveLength(1);
    expect(pushed[0].payload?.text).toBe("");
    expect(pushed[0].payload?.images).toEqual([URL]);
  });

  it("does not set images key when no images attached", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submit("hi");
    expect(pushed[0].payload).not.toHaveProperty("images");
  });

  it("ignores empty text with empty image list", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submit("", []);
    src.submit("   ");
    expect(pushed).toHaveLength(0);
  });
});

describe("user_input_source — submit with attached Threads", () => {
  const THREADS = [
    { id: "gmail:18c2", source: "gmail", title: "Quote reply" },
    { id: "codex:7", source: "codex", title: "Fix the flaky test" },
  ];

  it("carries the attached Threads on the payload, typed with text or alone, or spoken", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submit("handle these", [], undefined, THREADS);
    src.submit("", [], { sendId: "s1" }, THREADS);
    src.submitVoice("and this", THREADS);
    expect(pushed.map((e) => e.payload)).toEqual([
      { text: "handle these", threads_attached: THREADS },
      { text: "", send_id: "s1", threads_attached: THREADS },
      { text: "and this", threads_attached: THREADS },
    ]);
  });
});

describe("user_input_source — submit with attached files", () => {
  const FILES = [
    { kind: "file" as const, path: "/Users/me/notes.md" },
    { kind: "folder" as const, path: "/Users/me/Q4-Report" },
  ];

  it("carries files_attached on the payload, typed with text or alone", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submit("read these", [], undefined, undefined, undefined, FILES);
    src.submit("", [], undefined, undefined, undefined, FILES);
    expect(pushed.map((e) => e.payload)).toEqual([
      { text: "read these", files_attached: FILES },
      { text: "", files_attached: FILES },
    ]);
  });
});

describe("user_input_source — submitVoice", () => {
  it("pushes a user.voice_segment_ready envelope with text payload", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submitVoice("こんにちは");

    expect(pushed).toHaveLength(1);
    const e = pushed[0];
    expect(e.source).toBe("user_input_source");
    expect(e.event_name).toBe("user.voice_segment_ready");
    expect(e.dnd_override).toBe(true);
    expect(typeof e.ts).toBe("number");
    expect(e.payload?.text).toBe("こんにちは");
  });

  it("does not push when text is empty", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submitVoice("");
    src.submitVoice("   ");
    expect(pushed).toHaveLength(0);
  });

  it("trims surrounding whitespace from text", () => {
    const { bus, pushed } = fakeBus();
    const src = createUserInputSource(bus);
    src.submitVoice("  hello  ");
    expect(pushed[0].payload?.text).toBe("hello");
  });
});

describe("user_input_source — submitGuide", () => {
  it("pushes a user.text_submitted envelope whose payload carries the text and the guide key", () => {
    const { bus, pushed } = fakeBus();
    createUserInputSource(bus).submitGuide("controls", "YUI 조작법 알려줘");

    expect(pushed).toHaveLength(1);
    expect(pushed[0].event_name).toBe("user.text_submitted");
    expect(pushed[0].dnd_override).toBe(true);
    expect(pushed[0].payload).toEqual({ text: "YUI 조작법 알려줘", guide: "controls" });
  });
});
