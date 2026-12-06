// @vitest-environment jsdom
/**
 * quick-start.test.tsx — the no-agent path through the Connection page: the recommendation with the
 * agents' install guides, and the free Gemini key, confirmed by a model-list read and checked again once stored.
 */
import { act, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GEMINI_PRESET } from "../../../../../settings/backend/chat-provider-presets";
import type { EndpointOverrides } from "../../../../../settings/backend/endpoints-settings";
import { createEndpointsSettings } from "../../../../../settings/backend/endpoints-settings";
import { setLocale } from "../../../../../ui/i18n";
import { buildConnectionPage } from "../../test-helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REFUSED = "Google did not accept this key. Paste the key you copied again.";
const FAILED = "Could not reach Google. Check your internet connection and try again.";
const DONE = "Connected. You can start talking now.";
const OWN_SERVER_URL = "http://localhost:8643/v1";

const models = () => new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 });

const pages: { unmount(): void }[] = [];
function setup(
  fetchImpl: typeof globalThis.fetch = async () => models(),
  o: {
    getEndpointDefaults?: () => EndpointOverrides | undefined;
    url?: string;
    key?: string;
    chatApi?: string;
    model?: string;
  } = {},
) {
  const s = buildConnectionPage({
    fetch: fetchImpl,
    getEndpointDefaults: o.getEndpointDefaults,
    stores: ({ endpointsSettings, chatKeySettings }) => {
      endpointsSettings.set({
        chat_base_url: o.url ?? "",
        chat_api: o.chatApi ?? "",
        chat_model: o.model ?? "",
      });
      if (o.key) chatKeySettings.setApiKey(o.key);
    },
  });
  pages.push(s.page);
  const input = () => s.el.querySelector<HTMLInputElement>("#yui-start-key")!;
  /** Picks No agent yet and opens the free-key rows. */
  const openFree = () => {
    s.pick("No agent yet");
    s.click("If you don't want an agent, start with a free Gemini key");
  };
  const connect = async (key: string) => {
    act(() => {
      input().value = key;
    });
    s.click("Connect");
    await s.settle();
  };
  const expectNothingWritten = () => {
    expect(s.endpointsSettings.get().chat_base_url).toBe(o.url ?? "");
    expect(s.chatKeySettings.get().apiKey).toBe(o.key ?? "");
    expect(s.proactiveSettings.get().enabled).toBe(true);
    expect(s.scheduleSettings.get().enabled).toBe(true);
    expect(s.onConnected).not.toHaveBeenCalled();
  };
  return { ...s, input, openFree, connect, expectNothingWritten };
}

describe("the no-agent path", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    document.body.innerHTML = "";
  });

  it("recommends an agent with both install guides, then offers the free key as a link", () => {
    const s = setup();

    s.pick("No agent yet");

    expect(s.text(".yui-row__label, .yui-input-row__label")).toEqual([
      "Which agent?",
      "We strongly recommend using an agent",
    ]);
    expect(s.text(".yui-row__sub")).toContain(
      "YUI works best with an agent: she keeps its memory and tools, and speaks first on her own. Install OpenClaw or Hermes Agent, then pick it above.",
    );
    const guides = s.shown(".yui-start__guides a") as HTMLAnchorElement[];
    expect(guides.map((a) => [a.textContent, a.href])).toEqual([
      ["OpenClaw guide", "https://docs.openclaw.ai/install"],
      [
        "Hermes Agent guide",
        "https://hermes-agent.nousresearch.com/docs/getting-started/installation",
      ],
    ]);
    expect(s.text("button.yui-link-btn")).toContain(
      "If you don't want an agent, start with a free Gemini key",
    );
    expect(s.el.querySelector("#yui-start-key")).toBeNull();
    expect(s.el.querySelector('[role="switch"]')).toBeNull();
  });

  it("the free-key link opens what is sent, the key page, the paste row and the daily limit, in that order", () => {
    const s = setup();

    s.openFree();

    expect(s.text(".yui-row__label, .yui-input-row__label")).toEqual([
      "Which agent?",
      "We strongly recommend using an agent",
      "What gets sent",
      "Make a key",
      "Paste the key",
      "Daily limit",
    ]);
    expect(s.text("button.yui-link-btn")).not.toContain(
      "If you don't want an agent, start with a free Gemini key",
    );
    expect(s.el.querySelector('[role="switch"]')).toBeNull();
    const key = s.shown("a").find((a) => a.textContent === "Open key page") as HTMLAnchorElement;
    expect(key.href).toBe("https://aistudio.google.com/apikey");
    expect(key.target).toBe("_blank");
    expect(key.rel).toBe("noopener noreferrer");
  });

  it("says what is sent to Google, and that people may review it, before the Connect that agrees to it", () => {
    const s = setup();
    s.openFree();

    const order = s.shown(".yui-row__sub, button").map((el) => el.textContent ?? "");
    const sent = order.findIndex((text) =>
      text.startsWith(
        "Your conversation and the name and window title of the app in front go to Google.",
      ),
    );
    expect(sent).toBeGreaterThan(-1);
    expect(order[sent]).toContain("people may review them");
    expect(sent).toBeLessThan(order.indexOf("Connect"));
  });
});

describe("the free key", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    document.body.innerHTML = "";
  });

  it("a confirmed key writes the URL, model and key, turns check-ins and the schedule off, and connects once", async () => {
    const s = setup(undefined, { chatApi: "push" });
    s.openFree();

    await s.connect(" AIza-good ");

    expect(s.fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = s.fetchMock.mock.calls[0]!;
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/models");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer AIza-good");
    expect(s.endpointsSettings.get()).toMatchObject({
      chat_base_url: "https://generativelanguage.googleapis.com/v1beta/openai",
      chat_model: "models/gemini-3.5-flash-lite",
      chat_api: "chat_completions",
    });
    expect(s.chatKeySettings.get().apiKey).toBe("AIza-good");
    expect(s.proactiveSettings.get().enabled).toBe(false);
    expect(s.scheduleSettings.get().enabled).toBe(false);
    expect(s.onConnected).toHaveBeenCalledTimes(1);
    expect(s.text('[role="status"]')).toEqual([DONE]);
  });

  it("first free-key connect shows She starts conversations on her own off and toggles proactive and schedule together", async () => {
    const s = setup();
    s.openFree();

    await s.connect("AIza-good");

    const toggle = within(s.el).getByRole("switch", {
      name: "She starts conversations on her own",
    });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(s.text(".yui-row__sub")).toContain(
      "On the free tier this is off, so the free daily limit lasts longer. Turning it on also turns on scheduled greetings.",
    );

    act(() => toggle.click());

    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(s.proactiveSettings.get().enabled).toBe(true);
    expect(s.scheduleSettings.get().enabled).toBe(true);
    expect(s.text(".yui-row__sub")).toContain(
      "The free daily limit runs out sooner. You can change it on the Proactive page.",
    );

    act(() => toggle.click());

    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(s.proactiveSettings.get().enabled).toBe(false);
    expect(s.scheduleSettings.get().enabled).toBe(false);
    expect(s.text(".yui-row__sub")).toContain(
      "On the free tier this is off, so the free daily limit lasts longer. Turning it on also turns on scheduled greetings.",
    );
  });

  it("hides She starts conversations on her own on later visits", async () => {
    const s = setup();
    s.openFree();
    await s.connect("AIza-good");
    expect(
      within(s.el).getByRole("switch", { name: "She starts conversations on her own" }),
    ).not.toBeNull();

    s.entered();
    await s.settle();

    expect(
      within(s.el).queryByRole("switch", { name: "She starts conversations on her own" }),
    ).toBeNull();
  });

  it("hides She starts conversations on her own after a key replacement", async () => {
    const s = setup();
    s.openFree();
    await s.connect("AIza-good");
    expect(
      within(s.el).getByRole("switch", { name: "She starts conversations on her own" }),
    ).not.toBeNull();

    s.click("Change");
    await s.connect("AIza-new");

    expect(s.text('[role="status"]')).toEqual(["Key replaced"]);
    expect(
      within(s.el).queryByRole("switch", { name: "She starts conversations on her own" }),
    ).toBeNull();
  });

  it.each([
    ["refused 401", 401],
    ["refused 403", 403],
    ["http 400, a bad Gemini key", 400],
  ])("%s shows the refused line with the key page link and writes nothing", async (_, status) => {
    const s = setup(async () => new Response("{}", { status }));
    s.openFree();

    await s.connect("AIza-bad");

    expect(s.text('[role="alert"] span')).toEqual([REFUSED]);
    const link = s.shown('[role="alert"] a')[0] as HTMLAnchorElement;
    expect(link.href).toBe("https://aistudio.google.com/apikey");
    expect(link.textContent).toBe("Open key page again");
    expect(s.el.querySelector('[role="switch"]')).toBeNull();
    s.expectNothingWritten();
  });

  it.each<[string, typeof globalThis.fetch]>([
    [
      "unreachable",
      async () => {
        throw new TypeError("network");
      },
    ],
    ["http 500", async () => new Response("{}", { status: 500 })],
    ["malformed", async () => new Response("not json", { status: 200 })],
  ])("%s shows the failed line without the key link and writes nothing", async (_, fetchImpl) => {
    const s = setup(fetchImpl);
    s.openFree();

    await s.connect("AIza-any");

    expect(s.text('[role="alert"] span')).toEqual([FAILED]);
    expect(s.text('[role="alert"] a')).toEqual([]);
    expect(s.el.querySelector('[role="switch"]')).toBeNull();
    s.expectNothingWritten();
  });

  it("an empty key shows the need-key line and sends no request", async () => {
    const s = setup();
    s.openFree();

    await s.connect("   ");

    expect(s.text('[role="alert"] span')).toEqual(["Paste a key first."]);
    expect(s.fetchMock).not.toHaveBeenCalled();
    s.expectNothingWritten();
  });

  it("locks the key field and the button while the key is read, and unlocks them on a failure", async () => {
    let respond: (res: Response) => void = () => {};
    const s = setup(() => new Promise((r) => (respond = r)));
    s.openFree();

    await s.connect("AIza-slow");

    expect(s.input().disabled).toBe(true);
    expect(s.button("Connect").disabled).toBe(true);
    expect(s.text('[role="status"]')).toEqual(["Checking the key…"]);

    respond(new Response("{}", { status: 401 }));
    await s.settle();

    expect(s.input().disabled).toBe(false);
    expect(s.button("Connect").disabled).toBe(false);
    expect(s.text('[role="status"]')).toEqual([]);
  });

  it("a read still in flight at the page's teardown writes nothing", async () => {
    let respond: (res: Response) => void = () => {};
    const s = setup(() => new Promise((r) => (respond = r)));
    s.openFree();

    await s.connect("AIza-slow");
    s.page.unmount();
    respond(models());
    await s.settle();

    s.expectNothingWritten();
  });

  it.each([
    ["a server stored", { url: OWN_SERVER_URL }],
    [
      "the bundled config's server",
      {
        getEndpointDefaults: () => ({
          ...createEndpointsSettings().get(),
          chat_base_url: OWN_SERVER_URL,
        }),
      },
    ],
  ])("with %s, the free-key rows warn that the key replaces it", (_, o) => {
    const s = setup(undefined, o);
    s.click("Connect it");

    s.openFree();

    expect(s.text(".yui-start__own")).toEqual([
      "Connecting with this key replaces your current server with Google Gemini.",
    ]);
  });

  it("with the Gemini address and no key, the page stays on the first row with no warning", () => {
    const s = setup(undefined, { url: GEMINI_PRESET.url });

    s.openFree();

    expect(s.text(".yui-start__own")).toEqual([]);
    expect(s.el.querySelector(".yui-start__key-stack")).toBeNull();
  });
});

describe("the free key — connected", () => {
  beforeEach(() => setLocale("en"));
  afterEach(() => {
    for (const page of pages.splice(0)) page.unmount();
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("Change opens the key field, and a confirmed replacement writes only the key and says Key replaced", async () => {
    const s = setup(undefined, {
      url: GEMINI_PRESET.url,
      model: "models/custom",
      chatApi: "responses",
      key: "AIza-old",
    });

    s.click("Change");
    await s.connect("AIza-new");

    expect(s.chatKeySettings.get().apiKey).toBe("AIza-new");
    expect(s.endpointsSettings.get()).toMatchObject({
      chat_base_url: GEMINI_PRESET.url,
      chat_model: "models/custom",
      chat_api: "responses",
    });
    expect(s.proactiveSettings.get().enabled).toBe(true);
    expect(s.scheduleSettings.get().enabled).toBe(true);
    expect(s.onConnected).not.toHaveBeenCalled();
    expect(s.text('[role="status"]')).toEqual(["Key replaced"]);
  });

  it("a stored-key check that answers after a replacement wrote a new key shows nothing", async () => {
    let answerOld: (res: Response) => void = () => {};
    const s = setup(
      (_, init) => {
        const auth = new Headers(init?.headers).get("Authorization");
        return auth === "Bearer AIza-old"
          ? new Promise<Response>((r) => (answerOld = r))
          : Promise.resolve(models());
      },
      { url: GEMINI_PRESET.url, key: "AIza-old" },
    );
    act(() => s.page.focusKey());
    await s.settle();

    await s.connect("AIza-new");
    answerOld(new Response("{}", { status: 400 }));
    await s.settle();

    expect(s.chatKeySettings.get().apiKey).toBe("AIza-new");
    expect(s.text('[role="alert"]')).toEqual([]);
    expect(s.text('[role="status"]')).toEqual(["Key replaced"]);
  });

  it("reuses the verdict on the same key checked less than 60 seconds ago", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const s = setup(undefined, { url: GEMINI_PRESET.url, key: "AIza-old" });

    s.entered();
    await s.settle();
    act(() => s.page.focusKey());
    await s.settle();

    expect(s.fetchMock).toHaveBeenCalledTimes(1);
    expect(s.text('[role="status"]')).toEqual(["This key still works."]);

    act(() => s.chatKeySettings.setApiKey("AIza-other"));
    s.entered();
    await s.settle();
    vi.setSystemTime(Date.now() + 60_000);
    s.entered();
    await s.settle();

    expect(s.fetchMock).toHaveBeenCalledTimes(3);
  });
});
