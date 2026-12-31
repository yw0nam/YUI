import { describe, expect, it, vi } from "vitest";
import type { SpeechStream, SpeechStreamControl } from "../settings-bridge";
import { createRemoteSurfaces } from "./message-remote";
import { createStreamBridge } from "./stream-bridge";

function setup() {
  const asks = new Set<() => void>();
  const controls = new Set<(event: SpeechStreamControl) => void>();
  const emitted: SpeechStream[] = [];
  const remote = createRemoteSurfaces(
    createStreamBridge({
      presetId: "yui",
      settingsBridge: {
        emitSpeechStream: (event) => void emitted.push(event),
        onSpeechStreamAsk: (cb) => {
          asks.add(cb);
          return () => asks.delete(cb);
        },
        onSpeechStreamControl: (cb) => {
          controls.add(cb);
          return () => controls.delete(cb);
        },
      },
    }),
  );
  return {
    remote,
    emitted,
    ask: () => {
      for (const cb of asks) cb();
    },
    control: (event: SpeechStreamControl) => {
      for (const cb of controls) cb(event);
    },
  };
}

describe("createStreamBridge", () => {
  it("stamps each op the remote sends with its preset", () => {
    const { remote, emitted } = setup();

    remote.beginSpeech();

    expect(emitted).toEqual([{ preset: "yui", op: { op: "begin" } }]);
  });

  it("answers an ask with the name and the busy state", () => {
    const { remote, emitted, ask } = setup();
    remote.setName("Yui");
    remote.setBusy(true);
    emitted.length = 0;

    ask();

    expect(emitted).toEqual([
      { preset: "yui", op: { op: "name", name: "Yui" } },
      { preset: "yui", op: { op: "busy", busy: true } },
    ]);
  });

  it("runs an error's fix when the unified window's click names this preset", () => {
    const { remote, control } = setup();
    const onClick = vi.fn();
    remote.showInputError("Connect a backend first.", { label: "Open Connection", onClick });

    control({ preset: "other", op: { op: "input-error-action" } });
    expect(onClick).not.toHaveBeenCalled();
    control({ preset: "yui", op: { op: "input-error-action" } });

    expect(onClick).toHaveBeenCalledOnce();
  });
});

it("replays commands and the Command reply on a unified ready ask", () => {
  const { remote, emitted, ask } = setup();
  const commands = [{ name: "status", description: "Info", args: "" }];
  remote.setCommands(commands);
  remote.showCommandReply({ kind: "settled", name: "status", text: "OK" });
  emitted.length = 0;
  ask();
  expect(emitted).toEqual([
    { preset: "yui", op: { op: "commands", commands } },
    {
      preset: "yui",
      op: { op: "command-reply", reply: { kind: "settled", name: "status", text: "OK" } },
    },
    { preset: "yui", op: { op: "busy", busy: false } },
  ]);
  remote.dispose();
});
it("delivers command and close only to their named preset", () => {
  const { remote, control } = setup();
  const command = vi.fn();
  const close = vi.fn();
  remote.onCommand(command);
  remote.onCommandReplyClose(close);
  for (const preset of ["other", "yui"]) {
    control({ preset, op: { op: "command", name: "status", args: "" } });
    control({ preset, op: { op: "command-reply-close" } });
  }
  expect(command).toHaveBeenCalledExactlyOnceWith("status", "");
  expect(close).toHaveBeenCalledOnce();
  remote.dispose();
});

it("sends each sentence as it arrives, stamped with its preset and its number", () => {
  const { remote, emitted } = setup();
  remote.pushSpeech("One.", undefined, 0);
  remote.pushSpeech(" Two.", undefined, 1);

  expect(emitted).toEqual([
    { preset: "yui", op: { op: "push", text: "One.", sentence: 0 } },
    { preset: "yui", op: { op: "push", text: " Two.", sentence: 1 } },
  ]);
  remote.dispose();
});

it("delivers composing only to the preset it names", () => {
  const { remote, control } = setup();
  const seen: boolean[] = [];
  expect(typeof remote.onComposingChange).toBe("function");
  remote.onComposingChange((on) => seen.push(on));
  control({ preset: "other", op: { op: "composing", composing: true } });
  control({ preset: "yui", op: { op: "composing", composing: true } });
  control({ preset: "yui", op: { op: "composing", composing: false } });
  expect(seen).toEqual([true, false]);
  remote.dispose();
});
