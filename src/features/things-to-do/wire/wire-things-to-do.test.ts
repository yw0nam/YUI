// @vitest-environment jsdom
/** wire-things-to-do.test.ts — the Things to do picks, live availability and popover over recording fakes. */

import { act } from "react";
import { describe, expect, it } from "vitest";
import type { EndpointsConfig } from "../../../contract";
import type { ThingsAvailability } from "../../../io/bridge/message/things";
import type { RestChoice } from "../../../settings/rest/rest-choices";
import type { PopoverHost } from "../../../ui/surfaces/popover-host";
import { wireThingsToDo } from "./wire-things-to-do";

// React's act() only flushes in a test environment that says so.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Endpoints = Pick<EndpointsConfig, "chat_base_url">;

const AGENT: Endpoints = { chat_base_url: "http://agent.test/v1" };

function createHost() {
  const form = document.createElement("form");
  const button = document.createElement("button");
  button.type = "button";
  form.append(button);
  document.body.append(form);
  const host: PopoverHost = {
    form,
    button,
    focusField() {},
    isBusy: () => false,
    onBusyChange: () => () => {},
    onCommandListOpen: () => () => {},
    closeCommandList() {},
    onInputClose: () => () => {},
    setOpen() {},
  };
  return { host, form, button };
}

function setup(
  opts: { endpoints?: Endpoints; chatApi?: string; bundledChatApi?: string } = {},
  host: PopoverHost | null = null,
) {
  let endpoints = opts.endpoints ?? AGENT;
  let chatApi = opts.chatApi ?? "";
  let bundled = opts.bundledChatApi;
  const submitted: string[] = [];
  const started: RestChoice[] = [];
  const opened: string[] = [];
  const logs: Array<{ event: string; fields: Record<string, unknown> }> = [];
  const availability: ThingsAvailability[] = [];
  const listeners = new Set<() => void>();
  let inFlight = false;
  const interactions: string[] = [];
  /** The input the list opens beside, which each test may point at another window. */
  const input = { summoned: 0, isHere: true };
  const yui = wireThingsToDo({
    host,
    summonThings(openHere) {
      input.summoned += 1;
      if (input.isHere) openHere();
    },
    onWindowBlur: () => Promise.resolve(() => {}),
    userInput: {
      submit(text) {
        submitted.push(text);
      },
    },
    restSettings: {
      start(choice) {
        started.push(choice);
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
    setMessageAvailability(value) {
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
    input,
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

    expect(yui.availability).toEqual(["none"]);
  });

  it("publishes plain for a chat model without tools", () => {
    const yui = setup({ chatApi: "chat_completions" });

    expect(yui.availability).toEqual(["plain"]);
  });

  it("publishes agent for a bundled WebSocket chat api", () => {
    const yui = setup({ bundledChatApi: "websocket" });

    expect(yui.availability).toEqual(["agent"]);
  });

  it("publishes agent for a stored WebSocket chat api", () => {
    const yui = setup({ chatApi: "websocket" });

    expect(yui.availability).toEqual(["agent"]);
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

  it("mounts the popover on the host, opens it from code, and publishes availability to it and the message window", () => {
    const { host, form, button } = createHost();
    const yui = setup({}, host);
    try {
      const pop = form.querySelector(".yui-things-pop");
      expect(pop).not.toBeNull();
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(form.textContent).toContain("Using a chat model without tools.");

      act(() => {
        yui.yui.open();
      });
      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(pop?.classList.contains("is-open")).toBe(true);

      act(() => {
        yui.set({ endpoints: { chat_base_url: "" } });
      });
      expect(yui.availability).toEqual(["plain", "none"]);
      expect(form.textContent).not.toContain("Using a chat model without tools.");
    } finally {
      yui.yui.dispose();
      form.remove();
    }
  });

  it.each([
    ["opens the input with its list beside it", true, "true"],
    ["opens no list here while her chat's input is in another window", false, "false"],
  ])("%s", (_name, isHere, expanded) => {
    const { host, form, button } = createHost();
    const yui = setup({}, host);
    yui.input.isHere = isHere;
    try {
      act(() => yui.yui.open());

      expect([yui.input.summoned, button.getAttribute("aria-expanded")]).toEqual([1, expanded]);
    } finally {
      yui.yui.dispose();
      form.remove();
    }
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
    expect(yui.logs).toEqual([{ event: "things_request_dropped", fields: { reason: "busy" } }]);
  });

  it("starts a Focus and logs rest_set as things_to_do", () => {
    const yui = setup();
    yui.yui.run({ kind: "focus", choice: "focus_50" });

    expect(yui.started).toEqual(["focus_50"]);
    expect(yui.logs).toEqual([
      { event: "rest_set", fields: { choice: "focus_50", via: "things_to_do" } },
    ]);
    expect([yui.submitted, yui.opened]).toEqual([[], []]);
  });

  it("opens Settings on Connection for connect", () => {
    const yui = setup();
    yui.yui.run({ kind: "connect" });

    expect(yui.opened).toEqual(["connection"]);
    expect([yui.submitted, yui.started, yui.logs]).toEqual([[], [], []]);
  });
});
