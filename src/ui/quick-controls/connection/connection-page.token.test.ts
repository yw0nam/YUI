// @vitest-environment jsdom
/**
 * connection-page.token.test.ts — the Connection page's first row, and the path of an agent that
 * connects with a pasted gateway token: the prompt, the token's check, and each failure's next step.
 */
import { act, fireEvent } from "@testing-library/react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../../i18n";
import { buildConnectionPage, stubClipboard } from "../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OC_URL = "http://127.0.0.1:18789/v1";
const SKILL = "integrations/openclaw/skills/yui-openclaw-setup/SKILL.md";
const ACCEPTED = () =>
  new Response('{"error":{"message":"model: Invalid input","type":"invalid_request_error"}}', {
    status: 400,
  });

const pages: { unmount(): void }[] = [];
function build(o: Parameters<typeof buildConnectionPage>[0] = {}) {
  const s = buildConnectionPage(o);
  pages.push(s.page);
  const token = () => s.el.querySelector<HTMLInputElement>("#yui-start-gateway-token")!;
  const connect = async (value: string) => {
    act(() => {
      fireEvent.change(token(), { target: { value } });
    });
    s.click("Connect");
    await s.settle();
  };
  return { ...s, token, connect };
}

describe("createConnectionPage — the first row and the token path", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    document.body.innerHTML = "";
  });

  it("opens on the lead sentence and the agents, then No agent yet, with nothing picked and no path", () => {
    const s = build();

    expect(s.text(".yui-sec__note")[0]).toBe(
      "Connect the agent you already run. She keeps its memory and tools, and speaks first on her own.",
    );
    expect(s.text('.yui-start__choice [role="radio"]')).toEqual([
      "OpenClaw",
      "Hermes Agent",
      "No agent yet",
    ]);
    expect(s.shown('[role="radio"][aria-checked="true"]')).toEqual([]);
    expect(s.text(".yui-row__label, .yui-input-row__label")).toEqual(["Which agent?"]);
  });

  it("picking OpenClaw shows the prompt row with its skill page and the token row with the command", () => {
    const s = build();

    s.pick("OpenClaw");

    expect(s.text(".yui-row__label, .yui-input-row__label")).toEqual([
      "Which agent?",
      "Let your agent set up its side",
      "Paste the gateway token",
    ]);
    expect(s.text(".yui-row__sub")).toEqual([
      "Your agent follows the setup skill and checks its work.",
      "Run this in a terminal to print it.",
    ]);
    const steps = s.shown("a").find((a) => a.textContent === "Read the steps") as HTMLAnchorElement;
    expect(steps.href).toBe(`https://github.com/yw0nam/YUI/blob/v9.9.9/${SKILL}`);
    expect(s.text(".yui-start__cmd code")).toEqual(["openclaw gateway auth-token --show"]);
  });

  it("Copy prompt copies the prompt that names the skill's file at the app's version, then reads Copied", async () => {
    const clip = stubClipboard();
    const s = build();
    s.pick("OpenClaw");

    s.click("Copy prompt");
    await s.settle();

    expect(clip.writes).toEqual([
      `Connect my OpenClaw agent to YUI, the desktop character app I just installed, as its chat backend. Follow the setup skill at https://raw.githubusercontent.com/yw0nam/YUI/v9.9.9/${SKILL}, run every check in it, and finish by telling me what to do in YUI.`,
    ]);
    expect(s.text(".yui-start__agent-row .yui-pill")).toEqual(["Copied"]);
    expect(s.text(".yui-start__agent-row .yui-row__sub")).toEqual([
      "Paste it to your agent, then answer what it asks.",
    ]);
  });

  it("when the clipboard refuses, the prompt shows as text under the row", async () => {
    stubClipboard().refuse();
    const s = build();
    s.pick("OpenClaw");

    s.click("Copy prompt");
    await s.settle();

    expect(s.text(".yui-start__copy-text")).toEqual([
      expect.stringContaining(`at https://raw.githubusercontent.com/yw0nam/YUI/v9.9.9/`),
    ]);
  });

  it("an accepted token is stored when another page redraws on the address write", async () => {
    const s = build({ fetch: async () => ACCEPTED() });
    // What the Persona page's redraw does on an endpoints change: a synchronous flush of the panel.
    s.endpointsSettings.subscribe(() => flushSync(() => {}));
    s.pick("OpenClaw");

    await s.connect("tok-1");

    expect(s.chatKeySettings.get().apiKey).toBe("tok-1");
  });

  it("an accepted token writes the address, the model, Responses and the token, and connects once", async () => {
    const s = build({ fetch: async () => ACCEPTED() });
    s.pick("OpenClaw");

    await s.connect(" tok-1 ");

    expect(s.fetchMock).toHaveBeenCalledOnce();
    const [url, init] = s.fetchMock.mock.calls[0]!;
    expect(url).toBe(`${OC_URL}/responses`);
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer tok-1");
    expect(s.endpointsSettings.get()).toMatchObject({
      chat_base_url: OC_URL,
      chat_model: "openclaw/main",
      chat_api: "responses",
    });
    expect(s.chatKeySettings.get().apiKey).toBe("tok-1");
    expect(s.onConnected).toHaveBeenCalledOnce();
    expect(s.proactiveSettings.get().enabled).toBe(true);
    expect(s.scheduleSettings.get().enabled).toBe(true);
    expect(s.text(".yui-start__done")).toEqual(["Connected. You can start talking now."]);
  });

  const HELP = "Give this error to the agent that ran the setup.";
  it.each<[string, () => Response | Promise<Response>, string, string, string | null]>([
    [
      "a refused token (401)",
      () => new Response('{"error":{"message":"Unauthorized"}}', { status: 401 }),
      "The gateway refused the token.",
      "Run the command above again and paste the token it prints.",
      null,
    ],
    [
      "a refused token (403)",
      () => new Response("Forbidden", { status: 403 }),
      "The gateway refused the token.",
      "Run the command above again and paste the token it prints.",
      null,
    ],
    [
      "the endpoint off (404)",
      () => new Response("Not Found", { status: 404 }),
      "The gateway's Responses endpoint is off.",
      HELP,
      "404 Not Found",
    ],
    [
      "an unknown agent (400 without an error object)",
      () => new Response("Unknown agent 'x'.", { status: 400 }),
      "400 Unknown agent 'x'.",
      HELP,
      "400 Unknown agent 'x'.",
    ],
    [
      "a gateway still starting (503)",
      () => new Response("Plugin runtime is starting", { status: 503 }),
      "503 Plugin runtime is starting",
      HELP,
      "503 Plugin runtime is starting",
    ],
    [
      "an unreachable gateway",
      () => Promise.reject(new TypeError("network")),
      "Could not reach 127.0.0.1:18789",
      HELP,
      "Could not reach 127.0.0.1:18789",
    ],
  ])("%s shows its line and its next step, and writes nothing", async (_, answer, line, help, copied) => {
    const clip = stubClipboard();
    const s = build({ fetch: async () => answer() });
    s.pick("OpenClaw");

    await s.connect("tok-1");

    expect(s.text(".yui-start__paste .yui-start__err-text")).toEqual([line]);
    expect(s.text(".yui-start__paste .yui-start__err-help")).toEqual([help]);
    const copy = s.shown(".yui-start__paste .yui-start__err button").map((b) => b.textContent);
    expect(copy).toEqual(copied === null ? [] : ["Copy error"]);
    if (copied !== null) {
      s.click("Copy error");
      await s.settle();
      expect(clip.writes).toEqual([copied]);
    }
    expect(s.endpointsSettings.get().chat_base_url).toBe("");
    expect(s.chatKeySettings.get().apiKey).toBe("");
    expect(s.onConnected).not.toHaveBeenCalled();
  });

  it.each([
    ["the page's teardown", (s: ReturnType<typeof build>) => s.page.unmount()],
    ["another pick", (s: ReturnType<typeof build>) => s.pick("Hermes Agent")],
  ])("%s during the token's check writes nothing afterwards", async (_, interrupt) => {
    let answer: (res: Response) => void = () => {};
    const s = build({ fetch: () => new Promise<Response>((r) => (answer = r)) });
    s.pick("OpenClaw");
    await s.connect("tok-1");
    expect(s.text(".yui-start__paste .yui-start__checking")).toEqual(["Checking the token…"]);

    interrupt(s);
    answer(ACCEPTED());
    await s.settle();

    expect(s.endpointsSettings.get().chat_base_url).toBe("");
    expect(s.chatKeySettings.get().apiKey).toBe("");
    expect(s.onConnected).not.toHaveBeenCalled();
  });

  it("with another server configured, picking OpenClaw says connecting replaces it", () => {
    const s = build({
      stores: ({ endpointsSettings }) =>
        endpointsSettings.set({ chat_base_url: "http://localhost:11434/v1" }),
    });
    s.click("Connect it");

    s.pick("OpenClaw");

    expect(s.text(".yui-start__own")).toEqual([
      "Connecting replaces your current server with OpenClaw.",
    ]);
  });

  it("a gateway that does not answer in 10 seconds shows the timeout line with Copy error", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const s = build({ fetch: () => new Promise<Response>(() => {}) });
    s.pick("OpenClaw");
    act(() => {
      fireEvent.change(s.token(), { target: { value: "tok-1" } });
    });
    s.click("Connect");

    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(s.text(".yui-start__paste .yui-start__err-text")).toEqual([
      "127.0.0.1:18789 did not answer in time",
    ]);
    expect(s.text(".yui-start__paste .yui-start__err button")).toEqual(["Copy error"]);
    vi.useRealTimers();
  });
});
