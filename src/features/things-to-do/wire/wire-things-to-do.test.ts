/** wire-things-to-do.test.ts — the Things to do picks and the live availability over recording fakes. */

import { describe, expect, it } from "vitest";
import type { EndpointsConfig } from "../../../contract";
import type { ThingsAvailability } from "../../../io/bridge/message/things";
import type { RestChoice } from "../../../settings/rest/rest-choices";
import { wireThingsToDo } from "./wire-things-to-do";

type Endpoints = Pick<EndpointsConfig, "chat_base_url">;

const AGENT: Endpoints = { chat_base_url: "http://agent.test/v1" };

function setup(opts: { endpoints?: Endpoints; chatApi?: string; bundledChatApi?: string } = {}) {
  let endpoints = opts.endpoints ?? AGENT;
  let chatApi = opts.chatApi ?? "";
  let bundled = opts.bundledChatApi;
  const submitted: string[] = [];
  const started: Array<{ choice: RestChoice; opts: { goal?: string } }> = [];
  const opened: string[] = [];
  const logs: Array<{ event: string; fields: Record<string, unknown> }> = [];
  const availability: ThingsAvailability[] = [];
  const listeners = new Set<() => void>();
  let inFlight = false;
  const interactions: string[] = [];
  const yui = wireThingsToDo({
    userInput: {
      submit(text) {
        submitted.push(text);
      },
    },
    restSettings: {
      start(choice, restOpts) {
        started.push({ choice, opts: restOpts });
      },
    },
    endpointsSettings: {
      get: () => ({ chat_api: chatApi }),
      subscribe(cb) {
        listeners.add(cb);
        return () => {
          listeners.delete(cb);
        };
      },
    },
    getEndpoints: () => endpoints,
    getDefaultChatApi: () => bundled,
    openSettings: (page) => {
      opened.push(page);
    },
    log: {
      info(event, fields) {
        logs.push({ event, fields });
      },
    },
    inFlight: () => inFlight,
    noteInteraction() {
      interactions.push("note");
    },
    setAvailability(value) {
      availability.push(value);
    },
  });
  return {
    yui,
    submitted,
    started,
    opened,
    logs,
    availability,
    interactions,
    setInFlight(value: boolean) {
      inFlight = value;
    },
    set(next: { endpoints?: Endpoints; chatApi?: string; bundledChatApi?: string }) {
      if (next.endpoints) endpoints = next.endpoints;
      if (next.chatApi !== undefined) chatApi = next.chatApi;
      if (next.bundledChatApi !== undefined) bundled = next.bundledChatApi;
      for (const cb of listeners) cb();
    },
  };
}

describe("wireThingsToDo", () => {
  it("publishes none when no chat address is set", () => {
    const yui = setup({ endpoints: { chat_base_url: "" } });

    expect([yui.availability, yui.yui.availability()]).toEqual([["none"], "none"]);
  });

  it("publishes plain for a chat model without tools", () => {
    const yui = setup({ chatApi: "chat_completions" });

    expect([yui.availability, yui.yui.availability()]).toEqual([["plain"], "plain"]);
  });

  it("publishes agent for a bundled WebSocket chat api", () => {
    const yui = setup({ bundledChatApi: "websocket" });

    expect([yui.availability, yui.yui.availability()]).toEqual([["agent"], "agent"]);
  });

  it("publishes agent for a stored WebSocket chat api", () => {
    const yui = setup({ chatApi: "websocket" });

    expect([yui.availability, yui.yui.availability()]).toEqual([["agent"], "agent"]);
  });

  it("follows the endpoints setting live and stops after dispose", () => {
    const yui = setup({ endpoints: { chat_base_url: "" } });

    yui.set({ endpoints: AGENT, chatApi: "chat_completions" });
    yui.set({ chatApi: "websocket" });
    expect(yui.availability).toEqual(["none", "plain", "agent"]);

    yui.yui.dispose();
    yui.set({ chatApi: "chat_completions" });
    expect(yui.availability).toEqual(["none", "plain", "agent"]);
  });

  it("submits a request pick as one user message", () => {
    const yui = setup();
    yui.yui.run({ kind: "request", text: "Set up a morning briefing for me." });

    expect(yui.submitted).toEqual(["Set up a morning briefing for me."]);
    expect([yui.started, yui.opened, yui.logs]).toEqual([[], [], []]);
  });

  it("notes an interaction when it submits a request pick", () => {
    const yui = setup();
    yui.yui.run({ kind: "request", text: "Set up a morning briefing for me." });

    expect(yui.submitted).toEqual(["Set up a morning briefing for me."]);
    expect(yui.interactions).toEqual(["note"]);
  });

  it("drops a request pick while a turn is in flight and logs it", () => {
    const yui = setup();
    yui.setInFlight(true);
    yui.yui.run({ kind: "request", text: "Set up a morning briefing for me." });

    expect(yui.submitted).toEqual([]);
    expect(yui.interactions).toEqual([]);
    expect(yui.logs).toEqual([
      { event: "things_request_dropped", fields: { reason: "busy" } },
    ]);
  });

  it("starts a Focus with its goal and logs rest_set as things_to_do", () => {
    const yui = setup();
    yui.yui.run({ kind: "focus", choice: "focus_50", goal: "Review notes" });

    expect(yui.started).toEqual([{ choice: "focus_50", opts: { goal: "Review notes" } }]);
    expect(yui.logs).toEqual([
      { event: "rest_set", fields: { choice: "focus_50", via: "things_to_do" } },
    ]);
    expect([yui.submitted, yui.opened]).toEqual([[], []]);
  });

  it("starts a Focus without a goal", () => {
    const yui = setup();
    yui.yui.run({ kind: "focus", choice: "focus_25" });

    expect(yui.started).toEqual([{ choice: "focus_25", opts: { goal: undefined } }]);
    expect(yui.logs).toEqual([
      { event: "rest_set", fields: { choice: "focus_25", via: "things_to_do" } },
    ]);
  });

  it("opens Settings on Connection for connect", () => {
    const yui = setup();
    yui.yui.run({ kind: "connect" });

    expect(yui.opened).toEqual(["conn"]);
    expect([yui.submitted, yui.started, yui.logs]).toEqual([[], [], []]);
  });
});
