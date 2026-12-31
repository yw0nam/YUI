/**
 * turn-feed.test.ts — the owner slots over a real reasoning store and a recording tool sink.
 */

import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import type { ToolStatus } from "../../contract";
import { createReasoningStore } from "../../io/bridge/reasoning/reasoning-store";
import { createTurnFeed, type ToolActivity } from "./turn-feed";

let sink: Mock<(status: ToolStatus) => void>;
let store: ReturnType<typeof createReasoningStore>;
let activities: ToolActivity[];
let turnsOver: string[];
let sourcesLost: string[];
let feed: ReturnType<typeof createTurnFeed>;

beforeEach(() => {
  sink = vi.fn();
  store = createReasoningStore();
  activities = [];
  turnsOver = [];
  sourcesLost = [];
  feed = createTurnFeed({
    onToolStatus: sink,
    reasoning: store,
    onToolActivity: (activity) => activities.push(activity),
    onTurnOver: (owner) => turnsOver.push(owner),
    onSourceLost: (source) => sourcesLost.push(source),
  });
});

describe("turnFeed — tool slot", () => {
  it("a late done of an older turn leaves the newer turn's running chip alone", () => {
    feed.toolStatus("websocket:turn:a", "running", "t1");
    feed.toolStatus("websocket:turn:b", "running", "t2");
    feed.toolStatus("websocket:turn:a", "done", "t1");

    expect(sink).toHaveBeenLastCalledWith({ state: "running", tool_id: "t2" });

    feed.ended("websocket:turn:a");
    expect(sink).not.toHaveBeenCalledWith({ state: "idle" });

    feed.ended("websocket:turn:b");
    expect(sink).toHaveBeenLastCalledWith({ state: "idle" });
    expect(sink).toHaveBeenCalledTimes(3);
  });
});

describe("turnFeed — tool activity", () => {
  it("hears every running, done and failed before the slot check, so a late done still shows", () => {
    feed.toolStatus("websocket:turn:a", "running", "t1");
    feed.toolStatus("websocket:turn:b", "running", "t2");
    feed.toolStatus("websocket:turn:a", "done", "t1");

    expect(activities).toEqual([
      { turn: "websocket:turn:a", key: "tool:t1", state: "running" },
      { turn: "websocket:turn:b", key: "tool:t2", state: "running" },
      { turn: "websocket:turn:a", key: "tool:t1", state: "done" },
    ]);
    expect(sink).toHaveBeenLastCalledWith({ state: "running", tool_id: "t2" });
  });

  it("takes the turn, the key and the panel from the call", () => {
    feed.toolStatus("websocket:turn:7", "idle", undefined);
    feed.toolStatus("websocket:call:c1", "running", "look", {
      id: "c1",
      panel: "files",
      turn: "websocket:turn:7",
    });
    feed.toolStatus("websocket:turn:7", "failed", "web_search", { id: "c9", panel: "web" });

    expect(activities).toEqual([
      { turn: "websocket:turn:7", key: "id:c1", state: "running", panel: "files" },
      { turn: "websocket:turn:7", key: "id:c9", state: "failed", panel: "web" },
    ]);
  });

  it("hears the turn over and the source lost whoever holds the slot", () => {
    feed.ended("stream:1");
    feed.ended("stream:2");
    feed.sourceLost("websocket");
    feed.sourceLost("stream");

    expect(turnsOver).toEqual(["stream:1", "stream:2"]);
    expect(sourcesLost).toEqual(["websocket", "stream"]);
  });
});

describe("turnFeed — reasoning cycle", () => {
  it("a new owner's delta abandons the live cycle; only its own end or reply closes it", () => {
    feed.reasoning("stream:1", "a");
    feed.reasoning("stream:2", "b");

    expect(store.get()).toEqual({ text: "b", live: true });

    feed.ended("stream:1");
    expect(store.get()).toEqual({ text: "b", live: true });

    feed.replied("stream:1");
    expect(store.get()).toEqual({ text: "b", live: true });

    feed.replied("stream:2");
    expect(store.get()).toEqual({ text: "b", live: false });
  });

  it("a reply with no live cycle clears a finished text; full replaces the streamed text", () => {
    feed.reasoning("stream:1", "streamed");
    feed.replied("stream:1", "full text");
    expect(store.get()).toEqual({ text: "full text", live: false });

    feed.replied("stream:1");
    expect(store.get()).toEqual({ text: "", live: false });
  });
});

describe("turnFeed — abandonReasoning", () => {
  it("interrupts the owner's live cycle and leaves its running tool panel alone", () => {
    feed.toolStatus("websocket:turn:7", "running", "read_file");
    feed.reasoning("websocket:turn:7", "Thinking");

    feed.abandonReasoning("websocket:turn:7");

    expect(store.get()).toEqual({ text: "", live: false });
    expect(sink).toHaveBeenLastCalledWith({ state: "running", tool_id: "read_file" });
    expect(sink).not.toHaveBeenCalledWith({ state: "idle" });
  });

  it("ignores another owner's live cycle", () => {
    feed.reasoning("stream:1", "S");

    feed.abandonReasoning("websocket:turn:7");

    expect(store.get()).toEqual({ text: "S", live: true });
    expect(turnsOver).toEqual([]);
  });
});

describe("turnFeed — sourceLost", () => {
  it("ends the slots a lost source's owners hold and leaves another source's cycle alone", () => {
    feed.reasoning("websocket:turn:8", "p");
    feed.toolStatus("websocket:turn:9", "running", "t");
    feed.reasoning("stream:3", "s");

    feed.sourceLost("websocket");

    expect(sink).toHaveBeenLastCalledWith({ state: "idle" });
    expect(store.get()).toEqual({ text: "s", live: true });
  });
});
